// `orca pair` run in a terminal on the server talks to it over the server's own local socket, which has the
// owner's rights. The device it links must belong to the person whose terminal it is.
import { expect, it, vi } from 'vitest'
import { z } from 'zod'
import { pairedRuntimeConnectionFromOffer } from '../../../shared/remote-runtime/pairing/paired-runtime-connection'
import { parsePairingCode } from '../../../shared/remote-runtime/pairing/pairing'
import { root } from '../../runtime/agent-session/lifecycle/structured-agent-session-tab-authority.test-support'
import { readRuntimeMetadata } from '../../runtime/rpc/server/runtime-metadata'
import { sendRequest } from '../../runtime/rpc/server/runtime-rpc-test-harness'
import {
  CANARY,
  GARDEN_CHAT,
  MIA,
  startTeamServer,
  type TeamServer
} from '../team-server-people.test-support'

const Offered = z.object({
  ok: z.literal(true),
  result: z.object({ available: z.literal(true), pairingUrl: z.string(), deviceId: z.string() })
})

/** What the command names itself by: its own option, and what every command tells about where it runs. */
type From = { callerTerminalHandle?: string; terminalHandle?: string; agentSessionId?: string }

async function startServerWithCommands() {
  const team = await startTeamServer()
  // Reaching it from other computers is not part of this.
  vi.spyOn(team.server, 'ensureNetworkExposure').mockResolvedValue(undefined)
  const metadata = readRuntimeMetadata(root)
  const socket = metadata?.transports[0]?.endpoint
  if (!metadata || !socket) {
    throw new Error('the server has no local socket')
  }
  const orcaPair = ({ callerTerminalHandle, ...ranIn }: From) =>
    sendRequest(socket, {
      id: 'request',
      authToken: metadata.authToken,
      method: 'pairing.createOffer',
      params: { scope: 'runtime', address: '127.0.0.1', callerTerminalHandle },
      orchestrationCompatibilityEvidence: ranIn
    })
  return { team, orcaPair }
}

/** Connects the new device and looks at what it may do. */
async function whatItCanDo(team: TeamServer, offer: Record<string, unknown>) {
  const { pairingUrl, deviceId } = Offered.parse(offer).result
  const pairing = parsePairingCode(pairingUrl)
  if (!pairing) {
    throw new Error('not a pairing link')
  }
  const device = team.open(deviceId, pairedRuntimeConnectionFromOffer(pairing))
  const projects = JSON.stringify(await device.call('folderWorkspace.list', {}))
  return {
    projects: ['garden', CANARY].filter((name) => projects.includes(`"${name}"`)),
    settings: await device.refusal('settings.update', { branchPrefix: 'none' })
  }
}

it(
  "a device paired in a member's terminal has that member's access, not the owner's",
  async () => {
    const { team, orcaPair } = await startServerWithCommands()
    const mia = await team.connect(MIA)
    const hers = await team.openTerminal(mia, team.projects.garden)
    const owners = await team.openTerminal(team.owner, team.projects.garden)

    const pairIn = (handle: string) =>
      orcaPair({ callerTerminalHandle: handle, terminalHandle: handle })
    expect(await whatItCanDo(team, await pairIn(hers.terminal))).toEqual({
      projects: ['garden'],
      settings: 'Only team admins can do this (settings.update).'
    })
    expect(await whatItCanDo(team, await pairIn(owners.terminal))).toEqual({
      projects: ['garden', CANARY],
      settings: null
    })
  },
  /* It starts a whole server. */ 120_000
)

it(
  'no device is paired when it could only become the owner’s by mistake',
  async () => {
    const { team, orcaPair } = await startServerWithCommands()
    // Hers, but the server restarted since: it no longer knows from which device she opened it.
    team.directory.noteTerminalOwner('term_mias', MIA.id)
    const newTerminal =
      "The server can't tell which device this runs on. Open a new terminal in Orca and pair from there."
    const refused = {
      'in her terminal': [{ callerTerminalHandle: 'term_mias' }, newTerminal],
      // An older or changed command that leaves its option out still tells where it runs.
      'by a command that names its terminal only in passing': [
        { terminalHandle: 'term_mias' },
        newTerminal
      ],
      'by the agent of a chat, which several people may write in': [
        { agentSessionId: GARDEN_CHAT },
        "A chat can't pair a device. Open a terminal in Orca and pair from there."
      ]
    } satisfies Record<string, [From, string]>

    const answers: Record<string, unknown> = {}
    for (const [how, [from]] of Object.entries(refused)) {
      answers[how] = await orcaPair(from)
    }
    expect(answers).toMatchObject(
      Object.fromEntries(
        Object.entries(refused).map(([how, [, message]]) => [
          how,
          { ok: false, error: { message } }
        ])
      )
    )
  },
  /* It starts a whole server. */ 120_000
)
