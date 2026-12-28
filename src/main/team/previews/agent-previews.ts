// Orca Team: answers `orca-preview`, the command with which people and agents open previews from a project's
// terminals and chats.
import type { IncomingMessage, ServerResponse } from 'node:http'
import { z } from 'zod'
import { lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'
import { TEAM_PREVIEW_AUDIENCES } from '../../../shared/team/team-previews'
import { TeamAdminError } from '../admin/team-admin-service'
import {
  TeamHttpError,
  isDirectLocalRequest,
  readTeamJsonBody,
  sendTeamJson
} from '../http/team-http-request'
import { AppNotStarted, stoppedEarly, type KeptApps } from './kept-apps'
import { previewAsker, type AskerDeps, type PreviewAsker } from './preview-asker'
import type { TeamPreviews } from './team-previews'

const PATH = '/team/agent/previews'
/** The app's whole environment comes along. */
const MAX_BODY = 1024 * 1024
const WAIT_SECONDS = 100
const NO_ACCOUNTS = 'Previews need a team server with separate accounts on.'
const NO_ADDRESS =
  "Previews are off, because this server has no web address for them yet. The server's owner sets one up:"

const Asked = lazyZodSchema(() => {
  const port = z.number().int().min(1).max(65535)
  const audience = z.enum(TEAM_PREVIEW_AUDIENCES).optional()
  return z.object({ folder: z.string().max(4096), chat: z.string().max(200).optional() }).and(
    z.discriminatedUnion('do', [
      z.object({ do: z.literal('list') }),
      z.object({ do: z.literal('open'), port, audience }),
      z.object({ do: z.literal('stop'), port }),
      z.object({
        do: z.literal('start'),
        command: z.array(z.string()).min(1),
        env: z.record(z.string(), z.string()),
        port: port.optional(),
        wait: z.number().min(1).max(570).optional(),
        audience
      })
    ])
  )
})
type Asked = z.infer<typeof Asked>

type Deps = AskerDeps & {
  previews: TeamPreviews
  apps: KeptApps
  accountOfConnection: (clientPort: number, serverPort: number) => Promise<number | undefined>
}

export function createAgentPreviews(
  deps: Deps | null
): (request: IncomingMessage, response: ServerResponse) => boolean {
  deps?.previews.onChanged(() => void endUnseen(deps))
  return (request, response) => {
    if (request.url !== PATH) {
      return false
    }
    answer(deps, request, response).then(
      (body) => sendTeamJson(response, 200, body),
      (error: unknown) => {
        const isKnown =
          error instanceof TeamHttpError ||
          error instanceof TeamAdminError ||
          error instanceof AppNotStarted
        if (!isKnown) {
          console.warn('[team] a preview could not be opened from a program:', error)
        }
        sendTeamJson(response, error instanceof TeamHttpError ? error.status : 400, {
          message: isKnown ? error.message : 'The server could not do this. Its log says why.',
          ...(error instanceof AppNotStarted && { output: error.output })
        })
      }
    )
    return true
  }
}

const endUnseen = ({ previews, apps }: Deps): Promise<void> =>
  apps.endUnseen((preview) => previews.has(preview))

/** Web pages can send requests here too, through a browser that runs on the server. None can add this header or
 *  use this name without asking first. */
const isFromCommand = ({ headers, method }: IncomingMessage): boolean =>
  method === 'POST' &&
  headers['x-orca-preview'] === '1' &&
  headers.origin === undefined &&
  /^127\.0\.0\.1(:\d+)?$/.test(headers.host ?? '')

async function answer(
  deps: Deps | null,
  request: IncomingMessage,
  response: ServerResponse
): Promise<object> {
  if (!isDirectLocalRequest(request) || !isFromCommand(request)) {
    throw new TeamHttpError(404, 'not_found', 'Not found.')
  }
  if (!deps) {
    throw new TeamHttpError(403, 'forbidden', NO_ACCOUNTS)
  }
  // From the start: whoever asked may be gone before the answer to who it was is there.
  const gone = new AbortController()
  response.once('close', () => gone.abort(stoppedEarly()))
  const { remotePort, localPort } = request.socket
  const account =
    remotePort && localPort ? await deps.accountOfConnection(remotePort, localPort) : undefined
  const asked = Asked.safeParse(await readTeamJsonBody(request, MAX_BODY))
  if (!asked.success) {
    throw new TeamHttpError(400, 'invalid_request', 'Orca does not understand this request.')
  }
  const asker = await previewAsker(account, asked.data, deps)
  if ('refuse' in asker) {
    throw new TeamHttpError(403, 'forbidden', asker.refuse)
  }
  return doAsked(deps, asked.data, asker, gone.signal)
}

async function doAsked(
  deps: Deps,
  asked: Asked,
  { actor, project, account }: PreviewAsker,
  gone: AbortSignal
): Promise<object> {
  const { previews, apps } = deps
  const now = await previews.list(actor, project)
  if (now.address === 'missing') {
    return { message: NO_ADDRESS, setUp: true }
  }
  const onlyHere = now.address === 'this-computer'
  switch (asked.do) {
    case 'list':
      return {
        onlyHere,
        apps: [...new Set([...now.apps, ...now.previews].map(({ port }) => port))].map((port) => ({
          port,
          canBeShown: now.apps.some((app) => app.port === port && !app.hasPreview),
          command: apps.commandOn(project, port, account),
          previews: now.previews.filter((preview) => preview.port === port)
        }))
      }
    case 'open':
      return {
        onlyHere,
        preview: await previews.start(actor, project, asked.port, asked.audience, { gone })
      }
    case 'stop': {
      const shown = now.previews.filter(({ port }) => port === asked.port)
      if (shown.length === 0) {
        throw new TeamAdminError('not_found', `There is no preview of port ${asked.port} here.`)
      }
      const allowed = shown.filter(({ canChange }) => canChange)
      // Someone else's link from before links were fixed never comes back, so it ends only when it is all there is.
      const own = allowed.filter(
        ({ id, startedBy }) => startedBy === null || id.endsWith(`-${asked.port}`)
      )
      // Without one that they may stop, this says who may.
      for (const { id } of [own, allowed, shown].find((some) => some.length > 0) ?? []) {
        await previews.stop(actor, project, id)
      }
      // Its port is free by the time the command ends, for whatever starts next.
      await endUnseen(deps)
      return { stopped: asked.port }
    }
    case 'start': {
      const { command, env, port, wait = WAIT_SECONDS, folder } = asked
      const { app, running } = await apps.start(
        { account, project, folder, command, env: forApp(env), port, waitMs: wait * 1000 },
        gone
      )
      try {
        const kept = { account, commandHash: app.commandHash }
        const preview = await previews.start(actor, project, running.port, asked.audience, {
          kept,
          gone
        })
        app.preview = previews.live(preview.id)
        if (!app.preview) {
          throw stoppedEarly()
        }
        return { onlyHere, preview, app: running }
      } catch (error) {
        await app.stop()
        throw error
      }
    }
  }
}

/** The app is not part of the chat or terminal that asked for it. */
const forApp = (env: Record<string, string>): Record<string, string> =>
  Object.fromEntries(
    Object.entries(env).filter(([key]) => !/^(ORCA_|CLAUDECODE$|CLAUDE_CODE_|CODEX_)/.test(key))
  )
