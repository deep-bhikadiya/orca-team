// What a person can do is decided by the device their call comes from. These tests sign people in to a real
// server and call it over its real socket, so they fail when any step between the socket and the team's
// rules is lost: without it, every signed-in person would work with the owner's rights.
import { randomUUID } from 'node:crypto'
import { on, once } from 'node:events'
import { createServer, type Socket } from 'node:net'
import { join } from 'node:path'
import { deflateSync } from 'node:zlib'
import nacl from 'tweetnacl'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import WebSocket from 'ws'
import { z } from 'zod'
import {
  encodeDeviceProofMessage,
  type DeviceProofPurpose
} from '../../shared/remote-runtime/pairing/device-key-proof'
import {
  pairedRuntimeConnectionFromOffer,
  pairedRuntimeConnectionToken,
  type PairedRuntimeConnection
} from '../../shared/remote-runtime/pairing/paired-runtime-connection'
import { parsePairingCode } from '../../shared/remote-runtime/pairing/pairing'
import type { RuntimeRpcResponse } from '../../shared/remote-runtime/rpc/runtime-rpc-envelope'
import { teamAccessEndedMessage } from '../../shared/team/team-access'
import { TEAM_OTHERS_SESSION } from '../../shared/team/team-records'
import { SimulatedMobileE2EEV2Peer } from '../runtime/mobile-cloud-relay/testing/simulated-mobile-e2ee-v2-peer'
import {
  BEN,
  CANARY,
  CANARY_CHAT,
  MIA,
  OLIVIA,
  SAM,
  startTeamServer,
  type Connection,
  type TeamServer
} from './team-server-people.test-support'
import { phoneOf } from './team-member-phone.test-support'

const CodeForPhone = z.object({ deviceId: z.string(), pairingUrl: z.string() })
const PolledWorkspaces = z.looseObject({ snapshotId: z.string() })

let team: TeamServer
beforeEach(async () => {
  team = await startTeamServer()
}, /* It starts a whole server. */ 120_000)

/** What a person's app shows them, and the words each refused call answers. */
async function whatTheyCanDo(by: Pick<Connection, 'request' | 'refusal'>) {
  const { canary } = team.projects
  const projects = JSON.stringify(await by.request('folderWorkspace.list', {}))
  return {
    projects: ['garden', CANARY].filter((name) => projects.includes(`"${name}"`)),
    theServersOwnSettings: await by.refusal('settings.update', { branchPrefix: 'none' }),
    theOtherProject: await by.refusal('worktree.detectedList', { repo: `id:${canary.repoId}` }),
    aTerminalInTheOtherProject: await by.refusal('session.tabs.createTerminal', {
      worktree: `id:${canary.workspace}`
    })
  }
}

const EVERYTHING = {
  projects: ['garden', CANARY],
  theServersOwnSettings: null,
  theOtherProject: null,
  aTerminalInTheOtherProject: null
}
const NO_ACCESS = 'You do not have access to that project. Ask a team admin to add you.'
const GARDEN_ONLY = {
  projects: ['garden'],
  theServersOwnSettings: 'Only team admins can do this (settings.update).',
  theOtherProject: NO_ACCESS,
  aTerminalInTheOtherProject: NO_ACCESS
}

describe('a person connected to the team server', () => {
  it(
    'has the projects and rights of their role, on a computer and in a browser',
    async () => {
      const mia = await team.connect(MIA)
      const browser = await inTheirBrowser(mia)
      const people = {
        'the pairing of whoever set the server up': team.owner,
        'Olivia, the owner': await team.connect(OLIVIA),
        'Sam, an admin': await team.connect(SAM),
        'Mia, a member of the garden': mia,
        "Mia's browser": browser,
        'Ben, a member of the other project': await team.connect(BEN)
      }
      const can: Record<string, unknown> = {}
      for (const [person, connection] of Object.entries(people)) {
        can[person] = await whatTheyCanDo(connection)
      }

      browser.close()
      expect(can).toEqual({
        'the pairing of whoever set the server up': EVERYTHING,
        'Olivia, the owner': EVERYTHING,
        'Sam, an admin': EVERYTHING,
        'Mia, a member of the garden': GARDEN_ONLY,
        "Mia's browser": GARDEN_ONLY,
        'Ben, a member of the other project': {
          ...EVERYTHING,
          projects: [CANARY],
          theServersOwnSettings: GARDEN_ONLY.theServersOwnSettings
        }
      })
    },
    /* It starts a whole server. */ 120_000
  )

  it(
    'loses what an admin takes away while their app stays connected',
    async () => {
      const mia = await team.connect(MIA)
      const look = () => mia.refusal('worktree.detectedList', { repo: `id:${garden().repoId}` })
      expect(await look()).toBeNull()

      team.setPeople([OLIVIA, SAM, MIA, BEN], [])
      expect(await look()).toBe(NO_ACCESS)

      team.setPeople([OLIVIA, SAM, { ...MIA, status: 'suspended' }, BEN], team.gardenIds)
      expect(await look()).toBe(teamAccessEndedMessage('suspended'))
      // Not even what names no project.
      expect(await mia.refusal('status.get')).toBe(teamAccessEndedMessage('suspended'))
    },
    /* It starts a whole server. */ 120_000
  )

  it(
    'keeps to the models and effort levels that members may use, and an admin does not',
    async () => {
      const mia = await team.connect(MIA)
      const sam = await team.connect(SAM)
      team.setPeople([OLIVIA, SAM, MIA, BEN], team.gardenIds, {
        claude: { models: [{ id: 'sonnet', label: 'Sonnet' }], efforts: ['low', 'medium'] }
      })
      const offered = async (by: Connection) =>
        JSON.stringify(await by.call('agentSession.modelCatalog', { agent: 'claude' }))
      expect(await offered(mia)).toContain('"id":"sonnet"')
      expect(await offered(mia)).not.toMatch(/opus|xhigh|ultracode/i)

      const { workspace, repoId } = garden()
      const automation = {
        name: 'Nightly',
        prompt: 'Look for bugs',
        agentId: 'claude',
        repo: `id:${repoId}`,
        workspaceMode: 'new_per_run',
        rrule: 'FREQ=DAILY',
        dtstart: Date.UTC(2026, 0, 5),
        enabled: false,
        launchSetupPatch: { choices: { model: 'opus' } }
      }
      const text = {
        worktree: `id:${workspace}`,
        sourceControlAiResolvedParams: { agentId: 'claude', model: 'opus' }
      }
      const CALLS: Record<string, [string, unknown]> = {
        'an automation': ['automation.create', automation],
        'a bot': ['bots.create', { name: 'Scout', agent: 'claude', launch: { model: 'opus' } }],
        'a commit message': ['git.generateCommitMessage', text]
      }
      const answers: Record<string, string> = {}
      for (const [what, [method, params]] of Object.entries(CALLS)) {
        answers[what] = JSON.stringify(await mia.request(method, params))
      }
      const REFUSED = "Members of this team can't use Opus in Claude. Pick Sonnet."
      expect(answers).toEqual(
        Object.fromEntries(
          Object.keys(CALLS).map((what) => [what, expect.stringContaining(REFUSED)])
        )
      )
      expect(await sam.refusal('automation.create', automation)).toBeNull()
      expect(JSON.stringify(await sam.request('git.generateCommitMessage', text))).not.toContain(
        REFUSED
      )
    },
    /* It starts a whole server. */ 120_000
  )

  it('gets a sign-in link of their own, also when two people sign in at the same moment', () => {
    // Neither has connected yet: upstream hands out one unused link again and again.
    const [mias, bens] = [team.offer('Orca app'), team.offer('Orca app')]
    expect(bens.deviceId).not.toBe(mias.deviceId)
    expect(bens.pairing.deviceToken).not.toBe(mias.pairing.deviceToken)
  })
})

describe("a member's phone", () => {
  it(
    'works in their projects over a real connection, and nowhere else',
    async () => {
      const { canary } = team.projects
      const [mia, sam] = [await team.connect(MIA), await team.connect(SAM)]
      const phone = phoneOf(team, mia)
      const newTerminal = (where: string) => ({ worktree: `id:${where}` })

      expect(
        await phone.refusal('session.tabs.createTerminal', newTerminal(canary.workspace))
      ).toBe(NO_ACCESS)
      expect(
        await phone.refusal('rpc.callInParts', {
          method: 'session.tabs.createTerminal',
          params: newTerminal(canary.workspace)
        })
      ).toBe(NO_ACCESS)
      expect(await phone.refusal('accounts.antigravitySelect', { accountId: null })).toContain(
        'Only team admins'
      )
      // What it starts is hers on every device, and a colleague's stays private in the same project.
      const own = await team.openTerminal(phone, garden())
      const sams = await team.openTerminal(sam, garden())
      for (const device of [phone, mia]) {
        expect(await device.refusal('terminal.read', { terminal: own.terminal })).toBeNull()
        expect(await device.refusal('terminal.read', { terminal: sams.terminal })).toBe(
          TEAM_OTHERS_SESSION
        )
      }
      expect(await phone.refusal('terminal.send', { terminal: sams.terminal, text: 'x' })).toBe(
        TEAM_OTHERS_SESSION
      )
      expect(
        await phone.refusal('nativeChat.readSession', {
          agent: 'claude',
          sessionId: CANARY_CHAT,
          transcriptPath: canary.path
        })
      ).toBe(NO_ACCESS)
      // An admin's phone is not held back.
      expect(
        await phoneOf(team, sam).refusal(
          'session.tabs.createTerminal',
          newTerminal(canary.workspace)
        )
      ).toBeNull()
    },
    /* It starts a whole server. */ 120_000
  )

  it(
    'is cut off with its person, whichever way it was let in',
    async () => {
      const mia = await team.connect(MIA)
      team.server.letPhonesIn('127.0.0.1')
      const code = CodeForPhone.parse(
        await mia.call('pairing.pairedDesktop.createMobileOffer', { connectionMode: 'automatic' })
      )
      const link = parsePairingCode(code.pairingUrl)
      expect(link?.scope).toBe('mobile')
      const phones = [
        phoneOf(team, mia),
        team.open(code.deviceId, pairedRuntimeConnectionFromOffer(link!))
      ]
      // As the app asks: everything once, then only what changed.
      const poll = async (phone: Connection, afterSnapshotId: string | null) =>
        PolledWorkspaces.parse(
          await phone.call('worktree.ps', { afterSnapshotId, acceptRowDelta: true })
        )
      const held: string[] = []
      for (const phone of phones) {
        const workspaces = await poll(phone, null)
        held.push(workspaces.snapshotId)
        expect(JSON.stringify(workspaces)).toContain('garden')
        expect(JSON.stringify(workspaces)).not.toContain(CANARY)
      }
      team.setPeople([OLIVIA, SAM, MIA, BEN], [])
      for (const [index, phone] of phones.entries()) {
        expect(await poll(phone, held[index]!)).toMatchObject({ rowsFromBase: [] })
      }
      team.setPeople([OLIVIA, SAM, { ...MIA, status: 'suspended' }, BEN], team.gardenIds)
      for (const phone of phones) {
        expect(await phone.refusal('status.get')).toBe(teamAccessEndedMessage('suspended'))
      }
      expect(await mia.refusal('status.get')).toBe(teamAccessEndedMessage('suspended'))
    },
    /* It starts a whole server. */ 120_000
  )
})

const garden = () => team.projects.garden

/** A browser tab signed in as the person: it makes a key of its own and from then on shows only that. */
async function inTheirBrowser(app: Connection) {
  const key = nacl.sign.keyPair()
  const proof = (purpose: DeviceProofPurpose, transcriptHashB64: string): string =>
    base64(
      nacl.sign.detached(
        encodeDeviceProofMessage(purpose, Buffer.from(transcriptHashB64, 'base64')),
        key.secretKey
      )
    )
  const signIn = await browserSocket(app.connection, () => ({
    deviceToken: pairedRuntimeConnectionToken(app.connection)
  }))
  const registered = await signIn.request('pairing.registerDeviceKey', {
    devicePublicKeyB64: base64(key.publicKey),
    deviceProofB64: proof('register', signIn.transcriptHashB64),
    ephemeral: true
  })
  signIn.close()
  if (!registered.ok) {
    throw new Error(registered.error.message)
  }
  const { deviceId } = z.object({ deviceId: z.string() }).parse(registered.result)
  return browserSocket(app.connection, (transcriptHashB64) => ({
    deviceId,
    deviceProofB64: proof('auth', transcriptHashB64),
    clientCapabilities: []
  }))
}

const base64 = (bytes: Uint8Array): string => Buffer.from(bytes).toString('base64')

/** A browser's own connection code needs a browser, so this speaks its protocol. */
async function browserSocket(
  { endpoint, hostPublicKeyB64 }: PairedRuntimeConnection,
  auth: (transcriptHashB64: string) => Record<string, unknown>
) {
  const peer = new SimulatedMobileE2EEV2Peer(
    nacl.box.keyPair(),
    Buffer.from(hostPublicKeyB64, 'base64'),
    null
  )
  const socket = new WebSocket(endpoint)
  const received = on(socket, 'message')
  const next = async (): Promise<string> => String((await received.next()).value?.[0])
  await once(socket, 'open')
  socket.send(JSON.stringify(peer.hello))
  if (!peer.acceptReady(JSON.parse(await next()))) {
    throw new Error('this is not the server of the sign-in link')
  }
  const { transcriptHashB64 } = peer
  const say = (message: object): void => socket.send(peer.sealText(JSON.stringify(message)))
  say({ type: 'e2ee_auth', v: 2, transcriptHashB64, ...auth(transcriptHashB64) })
  expect(JSON.parse(peer.openText(await next()) ?? '')).toMatchObject({
    type: 'e2ee_authenticated'
  })
  const request = async (method: string, params: unknown = null) => {
    say({ id: method, method, params })
    const answer: RuntimeRpcResponse<unknown> = JSON.parse(peer.openText(await next()) ?? '')
    return answer
  }
  return {
    transcriptHashB64,
    request,
    refusal: async (method: string, params: unknown = null): Promise<string | null> => {
      const answer = await request(method, params)
      return answer.ok ? null : answer.error.message
    },
    close: () => socket.close()
  }
}

it(
  'how far a clone is shows only to the person who started it',
  async () => {
    const mia = await team.connect(MIA)
    const operationId = randomUUID()
    const remote = await slowRemote()
    try {
      const clone = team.owner.request('repo.cloneCancellable', {
        operationId,
        url: `git://127.0.0.1:${remote.port}/seeds.git`,
        destination: join(garden().path, '..')
      })
      const seen = (by: Pick<Connection, 'call'>) => by.call('repo.cloneProgress', { operationId })
      await vi.waitFor(
        async () =>
          expect(await seen(team.owner)).toEqual({
            progress: { phase: 'Receiving objects', percent: 12 }
          }),
        20_000
      )
      expect(await seen(mia)).toEqual({ progress: null })

      expect(await team.owner.call('repo.cloneCancel', { operationId })).toMatchObject({
        cancelled: true
      })
      expect(await clone).toMatchObject({ ok: true, result: { cancelled: true } })
    } finally {
      remote.close()
    }
  },
  /* It starts a whole server. */ 120_000
)

/** A Git server that sends 12 of 100 files and then nothing more. */
async function slowRemote(): Promise<{ port: number; close: () => void }> {
  const line = (data: string | Buffer): Buffer => {
    const body = Buffer.from(data)
    return Buffer.concat([Buffer.from((body.length + 4).toString(16).padStart(4, '0')), body])
  }
  const commit = 'a'.repeat(40)
  const emptyFile = Buffer.concat([Buffer.from([0x30]), deflateSync(Buffer.alloc(0))])
  const pack = Buffer.concat([
    Buffer.from('PACK'),
    Buffer.from([0, 0, 0, 2, 0, 0, 0, 100]),
    ...Array.from({ length: 12 }, () => emptyFile)
  ])
  const sockets = new Set<Socket>()
  const server = createServer((socket) => {
    sockets.add(socket)
    socket.on('error', () => {})
    let asked = ''
    socket.on('data', (data) => {
      const before = asked
      asked += data.toString('latin1')
      if (before === '') {
        socket.write(line(`${commit} HEAD\0side-band-64k\n`))
        socket.write(Buffer.concat([line(`${commit} refs/heads/main\n`), Buffer.from('0000')]))
      } else if (!before.includes('done\n') && asked.includes('done\n')) {
        socket.write(line('NAK\n'))
        socket.write(line(Buffer.concat([Buffer.from([1]), pack])))
      }
    })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  if (address === null || typeof address === 'string') {
    throw new Error('no port')
  }
  return {
    port: address.port,
    close: () => {
      sockets.forEach((socket) => socket.destroy())
      server.close()
    }
  }
}
