import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { LOCAL_EXECUTION_HOST_ID } from '../../shared/execution-host/execution-host'
import { makeTestBot } from '../bots/bot.test-fixture'
import { withTeamSharingOn } from '../bots/team-share/team-sharing-switch.test-fixture'
import { OrcaRuntimeService } from '../runtime/orca-runtime'
import { runWithActiveRpcCaller } from '../runtime/rpc/callers/active-call'
import { STATUS_METHODS } from '../runtime/rpc/methods/host-management/status'
import type { AuthenticatedMobileSocket } from '../runtime/rpc/mobile/mobile-socket-wiring'
import { devicePrincipalOf } from '../runtime/rpc/server/pairing/device-principal'
import { PushDispatcher } from '../runtime/push/push-dispatcher'
import { setTeamDeviceLookup } from './authz/team-device-ids'
import { teamPairingCreator } from './authz/team-pairing-creator'
import { denyTeamPhone, isRefusedTeamPhone } from './authz/team-phone-gate'
import { TeamDirectory, setActiveTeamDirectory } from './authz/team-directory'
import { TeamRuntimeRpcServer } from './team-runtime-rpc-server'
import type { TeamUser } from './store/team-store-types'

afterEach(() => {
  setActiveTeamDirectory(null)
  setTeamDeviceLookup(() => undefined)
})

const person = (id: string, role: TeamUser['role']): TeamUser => ({
  id,
  role,
  email: `${id}@example.com`,
  displayName: id,
  gitName: null,
  gitEmail: null,
  status: 'active',
  hasPassword: true,
  createdAt: 0,
  updatedAt: 0,
  lastSignInAt: null
})

function teamServer(users: TeamUser[]) {
  const server = new TeamRuntimeRpcServer({
    runtime: new OrcaRuntimeService(),
    methods: STATUS_METHODS,
    userDataPath: mkdtempSync(join(tmpdir(), 'team-phone-access-'))
  })
  server['loadPairingIdentity']()
  const directory = new TeamDirectory()
  directory.replace(users, [])
  setActiveTeamDirectory(directory)
  setTeamDeviceLookup((deviceId) => server.pairedDevice(deviceId))
  return { server, directory, registry: server['deviceRegistry']! }
}

it('keeps a pairing made in a browser terminal with its person once the browser key is forgotten', () => {
  const mem = person('mem', 'member')
  const { directory, registry } = teamServer([mem])
  const signIn = registry.addDevice('sign-in', 'runtime')
  directory.noteLink(signIn.deviceId, mem)
  const browser = registry.forkDeviceKey(
    signIn.deviceId,
    Buffer.alloc(32, 2).toString('base64'),
    'Browser tab',
    { ephemeral: true }
  )
  const createdByDeviceId = teamPairingCreator(browser.deviceId, 'term_1')
  const phone = registry.addDevice('Phone', 'mobile', 'network', [], { createdByDeviceId })
  registry.pruneIdleEphemeralDevices(Number.MAX_SAFE_INTEGER, () => false)
  expect(registry.getDevice(browser.deviceId)).toBeNull()
  expect(denyTeamPhone(registry.getDevice(phone.deviceId)!)).toContain('Phones of team members')
  expect(isRefusedTeamPhone(phone.deviceId)).toBe(true)
})

it("makes no pairing in a member's terminal when the server lost track of its device", () => {
  const { directory } = teamServer([person('mem', 'member')])
  directory.noteTerminalOwner('term_1', 'mem')
  expect(() => teamPairingCreator(undefined, 'term_1')).toThrow('Open a new terminal')
  expect(teamPairingCreator(undefined, 'term_of_nobody')).toBeUndefined()
})

it("makes no pairing from inside a chat, the owner's included", () => {
  const { directory } = teamServer([person('own', 'owner')])
  const chat = 'claude_0b7c1a52-6f0e-4c7e-9d5b-2f1f4f0c9a11'
  directory.noteTerminalOwner(chat, 'own')
  directory.noteTerminalOwner('term_1', 'own')
  const pairFrom = (chatId: string | undefined, creator?: string) =>
    runWithActiveRpcCaller(
      { kind: 'local-cli' },
      () => teamPairingCreator(creator, 'term_1'),
      chatId
    )
  expect(() => pairFrom(chat)).toThrow('Open a terminal')
  expect(() => pairFrom(chat, 'own-device')).toThrow('Open a terminal')
  expect(pairFrom(undefined)).toBeUndefined()
})

it("refuses the phone of a member's computer, also for calls to another host, and lets an admin's in", async () => {
  const { server, directory } = teamServer([person('mem', 'member'), person('adm', 'admin')])

  const answerTo = async (user: TeamUser, executionHost?: string): Promise<string> => {
    const computer = server['deviceRegistry']!.addDevice(`${user.id} computer`, 'runtime')
    directory.noteLink(computer.deviceId, user)
    const { devices } = server['syncDelegatedMobileDevices'](computer.deviceId, [
      { phoneKey: 'phone', name: 'Phone' }
    ])
    const answers: string[] = []
    await server['handleWebSocketMessage'](
      JSON.stringify({
        id: '1',
        method: 'status.get',
        deviceToken: devices[0]!.token,
        ...(executionHost ? { executionHost } : {})
      }),
      (response) => void answers.push(response),
      () => {}
    )
    return answers.join()
  }
  expect(await answerTo(person('adm', 'admin'))).toContain('"ok":true')
  expect(await answerTo(person('mem', 'member'))).toContain('Phones of team members')
  expect(await answerTo(person('mem', 'member'), 'runtime:other')).toContain(
    'Phones of team members'
  )
  expect(await answerTo(person('mem', 'member'), LOCAL_EXECUTION_HOST_ID)).toContain(
    'Phones of team members'
  )
})

// Orca lets each computer that is paired with a server open the workspaces of the people its agents are shared
// with, and act there as the owner does.
describe('an agent shared with somebody', () => {
  withTeamSharingOn()

  it("shows that person's workspace to the owner and admins, not to members", async () => {
    const [mia, sam] = [person('mia', 'member'), person('sam', 'admin')]
    const { server, directory, registry } = teamServer([mia, sam])
    const share = { shareId: 'share-1', kind: 'account', accountId: 'partner' } as const
    const bot = makeTestBot({
      id: 'helper',
      folderWorkspaceId: 'home',
      shares: [{ ...share, email: 'partner@example.com', addedAt: 1, acceptedAt: 2 }]
    })
    vi.spyOn(server['runtime'].bots, 'list').mockReturnValue([bot])

    const lookingInAs = async (user: TeamUser | null): Promise<string> => {
      const computer = registry.addDevice(`${user?.id} computer`, 'runtime')
      if (user) {
        directory.noteLink(computer.deviceId, user)
      }
      // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: what the server reads of a signed-in connection.
      const socket = {
        connectionId: 'socket',
        device: {
          ...devicePrincipalOf(computer),
          deviceToken: computer.token,
          teammateView: { botId: bot.id, accountId: share.accountId }
        },
        transcriptHashB64: null,
        clientCapabilities: [],
        transport: { transport: 'direct' }
      } as unknown as AuthenticatedMobileSocket
      const answers: string[] = []
      await server['handleWebSocketMessage'](
        JSON.stringify({ id: '1', method: 'status.get' }),
        (answer) => void answers.push(answer),
        () => true,
        undefined,
        undefined,
        null,
        socket
      )
      return answers.join()
    }
    const nobodyThere = 'unknown_tab_list_person'
    expect(await lookingInAs(mia)).toContain(nobodyThere)
    expect(await lookingInAs({ ...sam, status: 'suspended' })).toContain(nobodyThere)
    expect(await lookingInAs(sam)).not.toContain(nobodyThere)
    expect(await lookingInAs(null)).not.toContain(nobodyThere)
  })
})

it("sends no notification to a member's phone, while an admin's still gets all of them", () => {
  const [mia, sam] = [person('mia', 'member'), person('sam', 'admin')]
  const { server, directory, registry } = teamServer([mia, sam])
  for (const user of [mia, sam]) {
    const computer = registry.addDevice(`${user.id} computer`, 'runtime')
    directory.noteLink(computer.deviceId, user)
    const { devices } = server['syncDelegatedMobileDevices'](computer.deviceId, [
      { phoneKey: 'phone', name: 'Phone' }
    ])
    registry.setPushRegistration(devices[0]!.deviceId, {
      registrationId: `${user.id}'s phone`,
      filter: { onlyWhenDesktopAway: false },
      expiresAt: Date.UTC(2100, 0, 1)
    })
  }
  const sent: string[] = []
  const dispatcher = new PushDispatcher({
    client: {
      send: async ({ registrationIds, notification }) => {
        sent.push(...registrationIds.map((phone) => `${notification.kind ?? 'alert'} to ${phone}`))
        return {
          ok: true,
          results: registrationIds.map((registrationId) => ({ registrationId, status: 'queued' }))
        }
      }
    },
    registry
  })
  dispatcher.start()
  const numbered = { notificationSeq: 1, notificationEpoch: 'epoch' }
  dispatcher.enqueue({
    type: 'notification',
    source: 'agent-task-complete',
    title: 'Finished',
    body: 'What the agent said',
    ...numbered
  })
  dispatcher.enqueue({ type: 'dismiss', notificationId: 'n', ...numbered })
  expect(sent).toEqual(["alert to sam's phone", "dismiss to sam's phone"])
})
