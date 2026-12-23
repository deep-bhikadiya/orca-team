// Orca Team: stands between gh in a project's chats and GitHub. gh reaches it through a socket that only the
// project's account can open, and sends the chat's id where a token would be.
import { chmod, rm } from 'node:fs/promises'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import type { GitCaller, GoBetweenDeps } from './go-between'
import { answerGhGraphql, answerGhRest, type GhCall, type GhLinks } from './gh-calls'
import { API_HOST, UPLOADS_HOST } from './gh-rest-rules'
import { isGraphql, refuseGh } from './gh-answers'
import { readAll } from './go-between-headers'
import { UNREACHABLE, type Refusal } from './go-between-rules'

export type GhDoorDeps = Pick<GoBetweenDeps, 'callerOf' | 'tokenOf' | 'noteChange'> &
  GhLinks & {
    /** Only tests use others. */
    api?: string
    uploads?: string
  }

export type GhDoor = {
  /** Listens for a project's account at `path`, in a folder that nobody else can open. */
  open: (account: number, path: string) => Promise<void>
  close: () => Promise<void>
}

const NOT_YOURS = "Only this project's own chats can use gh here."
const NO_ADDRESS =
  "gh in a chat can only use GitHub's own addresses for repositories, on github.com."
const TOO_LONG =
  'This is more than a chat can send to GitHub in one call. Push it with Git instead.'
const NOT_THE_SAME = 'Someone else wrote in this chat in the meantime. Run this again.'
/** Held in memory to be checked, unlike a release's file. */
const MAX_BODY = 64 * 1024 * 1024
const LONGEST_BODY_MS = 5 * 60_000

export function createGhDoor(deps: GhDoorDeps): GhDoor {
  const servers = new Map<number, Promise<Server>>()
  const listen = async (account: number, path: string): Promise<Server> => {
    const server = createServer((request, response) => {
      answer(deps, account, request, response).catch((error: unknown) => {
        console.warn('[team] a gh call to GitHub failed:', error)
        refuseGh(request, response, UNREACHABLE, 502)
      })
    })
    // A large release file may take as long as it needs. `bodyOf` limits all else.
    server.requestTimeout = 0
    // Left by a server that did not stop by itself.
    await rm(path, { force: true })
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject)
      server.listen(path, resolve)
    })
    // The folder decides who gets here.
    await chmod(path, 0o666)
    server.unref()
    return server
  }
  return {
    async open(account, path) {
      const opened = servers.get(account) ?? listen(account, path)
      servers.set(account, opened)
      try {
        await opened
      } catch (error) {
        servers.delete(account)
        throw error
      }
    },
    async close() {
      const open = await Promise.allSettled(servers.values())
      servers.clear()
      await Promise.all(
        open.map(
          (one) =>
            new Promise<void>((resolve) => {
              if (one.status === 'rejected') {
                return resolve()
              }
              one.value.close(() => resolve())
              one.value.closeAllConnections()
            })
        )
      )
    }
  }
}

async function answer(
  deps: GhDoorDeps,
  account: number,
  request: IncomingMessage,
  response: ServerResponse
): Promise<void> {
  const chat = chatIn(request.headers.authorization) ?? ''
  const early = callerNow(deps, chat, account)
  if ('refuse' in early) {
    return refuseGh(request, response, early.refuse)
  }
  const host = request.headers.host?.toLowerCase()
  if (host !== API_HOST && host !== UPLOADS_HOST) {
    return refuseGh(request, response, NO_ADDRESS)
  }
  if (host === API_HOST && Number(request.headers['content-length'] ?? 0) > MAX_BODY) {
    return refuseGh(request, response, TOO_LONG)
  }
  const body = host === API_HOST ? await bodyOf(request) : undefined
  // Only now: until all of it was here, a program could have kept a call of an earlier writer's open.
  const admitted = callerNow(deps, chat, account)
  if ('refuse' in admitted) {
    return refuseGh(request, response, admitted.refuse)
  }
  const { caller } = admitted
  const call: GhCall = {
    request,
    response,
    host,
    body,
    ...(await accountFor(deps, chat, caller)),
    refusedNow: () => {
      const now = callerNow(deps, chat, account)
      if ('refuse' in now) {
        return now.refuse
      }
      const { person, project } = now.caller
      return person?.id === caller.person?.id && project === caller.project
        ? undefined
        : NOT_THE_SAME
    },
    links: deps,
    api: deps.api ?? `https://${API_HOST}`,
    uploads: deps.uploads ?? `https://${UPLOADS_HOST}`
  }
  return host === API_HOST && isGraphql(request) ? answerGhGraphql(call) : answerGhRest(call)
}

function callerNow(
  deps: GhDoorDeps,
  chat: string,
  account: number
): { caller: GitCaller } | Refusal {
  const caller = deps.callerOf(chat)
  // Every chat of a project comes from one account, so an id of another project's is refused.
  if (!caller?.isChat || caller.account !== account) {
    return { refuse: NOT_YOURS }
  }
  return caller.refuse === undefined ? { caller } : { refuse: caller.refuse }
}

async function bodyOf(request: IncomingMessage): Promise<Buffer> {
  const late = setTimeout(() => request.destroy(), LONGEST_BODY_MS)
  try {
    return await readAll(request, MAX_BODY)
  } finally {
    clearTimeout(late)
  }
}

async function accountFor(
  deps: GhDoorDeps,
  chat: string,
  { person, project }: GitCaller
): Promise<Pick<GhCall, 'project' | 'account' | 'used' | 'noteChange'>> {
  const token = person ? await deps.tokenOf(person.id) : undefined
  return {
    project,
    account: person && token ? { userId: person.id, token } : undefined,
    used: { person: person?.name ?? null, hasToken: token !== undefined, isChat: true },
    noteChange: (repository, what) => {
      if (person) {
        deps.noteChange({ userId: person.id, project, repository, chat, what })
      }
    }
  }
}

function chatIn(header: string | undefined): string | undefined {
  const [, sent] = /^(?:token|bearer) (\S+)$/i.exec(header ?? '') ?? []
  try {
    return sent && decodeURIComponent(sent)
  } catch {
    return undefined
  }
}
