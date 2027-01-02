import { afterEach, describe, expect, it } from 'vitest'
import { TeamStore } from '../store/team-store'
import { TEAM_STORE_OPS, type TeamStoreRemote } from '../store/team-store-ops'
import { TeamSignInService } from '../auth/team-sign-in'
import { TeamAdminService } from './team-admin-service'
import type { TeamPairedDevice } from './team-paired-devices'
import { AgentLimitService } from '../agent-limits/agent-limit-service'
import { listTeamActivity, TEAM_ACTIVITY_PAGE } from './team-audit-service'
import { TEAM_ADMIN_METHODS } from './team-admin-methods'
import { TeamRoleService } from './team-role-service'
import { setTeamRuntime, type TeamRuntime } from './team-runtime'
import { TeamDirectory, setActiveTeamDirectory } from '../authz/team-directory'
import { OrcaRuntimeService } from '../../runtime/orca-runtime'
import { RpcDispatcher } from '../../runtime/rpc/dispatcher'
import type { RpcCallerScope } from '../../runtime/rpc/callers/rpc-caller-scope'

function remote(store: TeamStore): TeamStoreRemote {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: test stand-in for the worker; each op calls the same store method.
  return Object.fromEntries(
    TEAM_STORE_OPS.map((op) => [
      op,
      async (...args: unknown[]) => Reflect.apply(store[op], store, args)
    ])
  ) as TeamStoreRemote
}

const COMPUTERS: readonly TeamPairedDevice[] = [
  { deviceId: 'device-1', name: 'Offer', scope: 'runtime', pairedAt: 1, lastSeenAt: 2 },
  {
    deviceId: 'device-1-fork',
    forkedFrom: 'device-1',
    name: 'Laptop',
    scope: 'runtime',
    pairedAt: 1,
    lastSeenAt: 3
  },
  { deviceId: 'device-2', name: 'Laptop', scope: 'runtime', pairedAt: 1, lastSeenAt: 2 },
  { deviceId: 'device-3', name: 'Laptop', scope: 'runtime', pairedAt: 1, lastSeenAt: 2 },
  { deviceId: 'device-4', name: 'Laptop', scope: 'runtime', pairedAt: 1, lastSeenAt: 2 },
  { deviceId: 'owner-cli', name: 'orca pair', scope: 'runtime', pairedAt: 1, lastSeenAt: 2 }
]

describe('team administration', () => {
  const stores: TeamStore[] = []
  afterEach(() => {
    setTeamRuntime(null)
    setActiveTeamDirectory(null)
    stores.splice(0).forEach((store) => store.dispose())
  })

  async function setUp(paired: readonly TeamPairedDevice[] = COMPUTERS) {
    const store = TeamStore.open(':memory:')
    stores.push(store)
    const revoked: string[] = []
    let minted = 0
    const signIn = new TeamSignInService(remote(store), () => {
      minted += 1
      return {
        deviceId: `device-${minted}`,
        pairingUrl: 'x',
        webClientUrl: null,
        offerExpiresAt: null
      }
    })
    const admin = new TeamAdminService({
      store: remote(store),
      revokeDevice: (deviceId) => revoked.push(deviceId),
      listPairedDevices: () => paired,
      reloadDirectory: () => {},
      publicAddress: 'https://code.example.com'
    })
    const owner = await signIn.setUpOwner({
      email: 'owner@example.com',
      displayName: 'Owner',
      password: 'owner-password'
    })
    const join = async (role: 'admin' | 'member', email: string) => {
      const link = await admin.createInvite(owner, { role, expiresInHours: 1 })
      await signIn.redeemInvite({
        token: link.token,
        email,
        displayName: email,
        password: 'a-good-password',
        clientKind: 'cli'
      })
      return store.getUserByEmail(email)!
    }
    return { store, admin, signIn, owner, revoked, join }
  }

  it('lets members do none of the admin actions', async () => {
    const { admin, join } = await setUp()
    const member = await join('member', 'member@example.com')
    const other = await join('member', 'other@example.com')
    await expect(admin.createInvite(member, { role: 'member', expiresInHours: 1 })).rejects.toThrow(
      'permission'
    )
    await expect(admin.setRole(member, other.id, 'admin')).rejects.toThrow('permission')
    await expect(admin.setStatus(member, other.id, 'suspended')).rejects.toThrow('permission')
    await expect(admin.listMembers(member)).rejects.toThrow('permission')
    await expect(admin.setSetting(member, 'x', 1)).rejects.toThrow('permission')
  })

  it('lets the owner and admins limit what members may use, and nobody else', async () => {
    const { store, owner, join } = await setUp()
    const people = { owner, admin: await join('admin', 'admin@example.com') }
    const member = await join('member', 'member@example.com')
    let reloads = 0
    const limits = new AgentLimitService({
      store: remote(store),
      reloadDirectory: () => void (reloads += 1)
    })
    const limit = { models: [{ id: 'sonnet', label: 'Sonnet' }], efforts: ['low'], speeds: [] }
    await expect(limits.set(member, { agent: 'claude', limit })).rejects.toThrow('permission')
    await expect(limits.get(member)).rejects.toThrow('permission')
    for (const person of Object.values(people)) {
      expect(await limits.set(person, { agent: 'claude', limit })).toEqual({ claude: limit })
      // Someone else changed it since this page was read.
      await expect(
        limits.set(person, { agent: 'claude', limit: { efforts: ['high'] }, was: null })
      ).rejects.toThrow('Somebody else changed')
      expect(await limits.set(person, { agent: 'claude', limit: null, was: limit })).toEqual({})
    }
    expect(reloads).toBe(4)
    const { entries } = await listTeamActivity(remote(store), owner, {})
    expect(
      entries
        .filter(({ action }) => action === 'agents.limits.changed')
        .map(({ actor, target, detail }) => [actor?.id, target?.name, detail])
    ).toEqual(
      [people.admin.id, owner.id].flatMap((id) => [
        [id, 'Claude', { agent: 'claude' }],
        [id, 'Claude', { agent: 'claude', models: ['Sonnet'], efforts: ['low'], speeds: [] }]
      ])
    )
  })

  it('lets admins manage members but never the owner or their own access', async () => {
    const { admin, owner, join } = await setUp()
    const second = await join('admin', 'admin@example.com')
    const member = await join('member', 'member@example.com')
    expect((await admin.setRole(second, member.id, 'admin')).role).toBe('admin')
    await expect(admin.setStatus(second, owner.id, 'suspended')).rejects.toThrow(
      "can't change the owner"
    )
    await expect(admin.setStatus(second, second.id, 'removed')).rejects.toThrow('your own access')
  })

  it('revokes a removed or reset person’s devices, and a reset link sets a new password', async () => {
    const { admin, owner, revoked, join, signIn, store } = await setUp()
    const member = await join('member', 'member@example.com')
    const reset = await admin.resetAccess(owner, member.id)
    expect(revoked).toEqual(['device-1'])
    expect(reset.url).toMatch(/^https:\/\/code\.example\.com\/team\/join#invite=/)
    await expect(
      signIn.signIn({ email: 'member@example.com', password: 'a-good-password', clientKind: 'cli' })
    ).rejects.toThrow()
    await signIn.redeemInvite({
      token: reset.token,
      email: 'member@example.com',
      displayName: '',
      password: 'a-new-password',
      clientKind: 'cli'
    })
    expect(store.getUserByEmail('member@example.com')?.role).toBe('member')
    await admin.setStatus(owner, member.id, 'removed')
    expect(revoked).toEqual(['device-1', 'device-2'])
  })

  it('shows people their own devices, admins every device, and limits who revokes what', async () => {
    const { admin, owner, revoked, join, signIn, store } = await setUp()
    const member = await join('member', 'member@example.com')
    const other = await join('member', 'other@example.com')
    expect(await admin.listDevices(member)).toMatchObject([
      { deviceId: 'device-1', name: 'Laptop', lastSeenAt: 3 }
    ])
    const boss = await join('admin', 'admin@example.com')
    await signIn.signIn({ email: owner.email, password: 'owner-password', clientKind: 'web' })
    const all = await admin.listDevices(boss)
    expect(all.map((device) => [device.deviceId, device.person, device.canEnd])).toEqual([
      ['device-1', 'member@example.com', true],
      ['device-2', 'other@example.com', true],
      ['device-3', 'admin@example.com', true],
      ['device-4', 'Owner', false],
      ['owner-cli', null, false]
    ])
    for (const deviceId of ['device-4', 'owner-cli']) {
      await expect(admin.revokeDevice(boss, deviceId)).rejects.toThrow('Only the owner')
    }
    const [ownerSession] = store.listSessions(owner.id)
    await expect(admin.revokeSession(boss, ownerSession.id)).rejects.toThrow('Only the owner')
    await expect(admin.revokeDevice(other, 'device-1')).rejects.toThrow('permission')
    await expect(admin.revokeDevice(member, 'owner-cli')).rejects.toThrow('permission')
    await admin.revokeDevice(member, 'device-1')
    expect(revoked).toEqual(['device-1'])
    expect(await admin.listDevices(member)).toEqual([])
    expect(store.listSessions(member.id)).toEqual([])
    const [session] = await admin.listSessions(other)
    await expect(admin.revokeSession(member, session.id)).rejects.toThrow('permission')
    await admin.revokeSession(owner, session.id)
    expect(revoked).toEqual(['device-1', 'device-2'])
    expect(store.listSessions(other.id)).toEqual([])
  })

  it('lists a phone with its person’s devices, and ends that phone alone', async () => {
    const row = { name: 'Phone', scope: 'mobile', pairedAt: 1, lastSeenAt: 2 } as const
    const { admin, revoked, join, signIn, store } = await setUp([
      ...COMPUTERS.slice(0, 1),
      { ...row, deviceId: 'by-browser', cameFrom: ['by-browser', 'browser-key', 'device-1'] },
      {
        ...row,
        deviceId: 'signed-in',
        forkedFrom: 'device-3',
        cameFrom: ['signed-in', 'device-3']
      },
      // The computer it comes through lists this one, and would let it in again.
      { ...row, deviceId: 'by-app', relayedBy: 'device-1', cameFrom: ['by-app', 'device-1'] }
    ])
    const member = await join('member', 'member@example.com')
    const other = await join('member', 'other@example.com')
    await signIn.signIn({
      email: member.email,
      password: 'a-good-password',
      clientKind: 'mobile'
    })
    const listed = async () =>
      (await admin.listDevices(member, 'signed-in')).map((one) => one.deviceId)
    expect(await listed()).toEqual(['device-1', 'by-browser', 'signed-in'])
    expect(
      (await admin.listDevices(member, 'signed-in')).find((one) => one.current)?.deviceId
    ).toBe('signed-in')
    expect(await admin.listDevices(other)).toEqual([])
    await expect(admin.revokeDevice(other, 'by-browser')).rejects.toThrow('permission')

    await admin.revokeDevice(member, 'by-browser')
    expect(revoked).toEqual(['by-browser'])
    expect(store.listSessions(member.id)).toHaveLength(2)
    await admin.revokeDevice(member, 'signed-in')
    expect(revoked).toEqual(['by-browser', 'signed-in', 'device-3'])
    expect(store.listSessions(member.id)).toHaveLength(1)
    expect(await listed()).toEqual(['device-1', 'by-browser'])
  })

  it('reads the activity log to admins only, a page at a time, with what was done to a person', async () => {
    const { admin, owner, join, store } = await setUp()
    const member = await join('member', 'member@example.com')
    const boss = await join('admin', 'admin@example.com')
    await expect(listTeamActivity(remote(store), member, {})).rejects.toThrow('permission')
    await admin.setRole(owner, member.id, 'admin')
    const read = (options: { beforeId?: number; userId?: string }) =>
      listTeamActivity(remote(store), boss, options)
    expect((await read({ userId: member.id })).entries).toMatchObject([
      {
        action: 'members.role.changed',
        actor: { name: 'Owner' },
        target: { id: member.id, name: 'member@example.com' },
        detail: { to: 'admin' }
      },
      { action: 'auth.sign_in', actor: { id: member.id }, target: { id: member.id } },
      { action: 'members.invite.redeemed', actor: { id: member.id } }
    ])
    store.appendAudit({
      action: 'access.session.granted',
      actorUserId: owner.id,
      detail: { terminal: 'handle', level: 'view' }
    })
    expect((await read({})).entries[0].detail).toEqual({ level: 'view' })
    for (let index = 0; index < TEAM_ACTIVITY_PAGE; index++) {
      store.appendAudit({ action: 'terminal.started', actorUserId: owner.id })
    }
    const first = await read({})
    expect(first.entries).toHaveLength(TEAM_ACTIVITY_PAGE)
    expect(first.more).toBe(true)
    const next = await read({ beforeId: first.entries.at(-1)?.id })
    expect(next.more).toBe(false)
    expect(next.entries[0].action).toBe('access.session.granted')
    expect(next.entries.at(-1)?.action).toBe('team.owner.created')
  })

  it('lets only the owner change what a role may do, and the server follows it', async () => {
    const { admin, owner, join, store } = await setUp()
    const boss = await join('admin', 'admin@example.com')
    const member = await join('member', 'member@example.com')
    const roles = new TeamRoleService({ store: remote(store), reloadDirectory: () => {} })
    for (const actor of [boss, member]) {
      await expect(
        roles.set(actor, { role: 'admin', permission: 'members.manage', allowed: true })
      ).rejects.toThrow('Only the owner')
    }
    // With this a member could reset an admin and take the account over.
    await expect(
      roles.set(owner, { role: 'member', permission: 'members.manage', allowed: true })
    ).rejects.toThrow("can't be given")
    await expect(
      // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: proves the runtime check for an untyped caller.
      roles.set(owner, { role: 'owner' as 'admin', permission: 'members.manage', allowed: false })
    ).rejects.toThrow("can't be given")

    await roles.set(owner, { role: 'admin', permission: 'devices.manage', allowed: false })
    const changed = await roles.set(owner, {
      role: 'admin',
      permission: 'members.roles.manage',
      allowed: false
    })
    expect(changed.admin).not.toContain('devices.manage')
    expect(changed.admin).toContain('members.manage')
    await expect(admin.setRole(boss, member.id, 'admin')).rejects.toThrow('permission')
    await expect(admin.createInvite(boss, { role: 'admin', expiresInHours: 1 })).rejects.toThrow()
    expect((await admin.listDevices(boss)).map((device) => device.person)).toEqual([
      'admin@example.com'
    ])
    const [memberSignIn] = store.listSessions(member.id)
    await expect(admin.revokeSession(boss, memberSignIn.id)).rejects.toThrow('permission')

    const forAdmin = await admin.createInvite(owner, { role: 'admin', expiresInHours: 1 })
    await roles.set(owner, { role: 'member', permission: 'members.invite', allowed: true })
    await admin.createInvite(member, { role: 'member', expiresInHours: 1 })
    await expect(admin.revokeInvite(member, forAdmin.invite.id)).rejects.toThrow('permission')
    await expect(admin.listMembers(member)).rejects.toThrow('permission')
    expect(store.permissionsForRole('owner')).toContain('members.roles.manage')
  })

  it('hands a reset account over only by the reset link, not by a member’s invite', async () => {
    const { admin, owner, join, signIn, store } = await setUp()
    const boss = await join('admin', 'admin@example.com')
    const member = await join('member', 'member@example.com')
    store.changeRolePermissions('member', ['members.invite'], true)
    const trap = await admin.createInvite(member, {
      role: 'member',
      email: 'admin@example.com',
      expiresInHours: 1
    })
    const reset = await admin.resetAccess(owner, boss.id)
    const use = (token: string) =>
      signIn.redeemInvite({
        token,
        email: 'admin@example.com',
        displayName: 'x',
        password: 'a-new-password',
        clientKind: 'web'
      })
    await expect(use(trap.token)).rejects.toThrow('already belongs')
    expect((await use(reset.token)).user.role).toBe('admin')
  })

  it('resets the owner password only for a call the server’s own socket stamped', async () => {
    const { store, admin, signIn, owner, revoked, join } = await setUp()
    await join('member', 'member@example.com')
    await join('admin', 'admin@example.com')
    const ownerSignIn = (password: string) =>
      signIn.signIn({ email: owner.email, password, clientKind: 'web' })
    await ownerSignIn('owner-password')
    const directory = new TeamDirectory()
    directory.replace(store.listUsers(true), store.listDevices())
    setActiveTeamDirectory(directory)
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the method under test uses only these parts.
    setTeamRuntime({
      store: remote(store),
      directory,
      admin,
      ownerSetupCode: async () => 'code'
    } as TeamRuntime)
    const dispatcher = new RpcDispatcher({
      runtime: new OrcaRuntimeService(),
      methods: TEAM_ADMIN_METHODS
    })
    const reset = (callerScope: RpcCallerScope | undefined, password = 'new-owner-password') =>
      dispatcher.dispatch(
        { id: '1', authToken: '', method: 'team.owner.resetPassword', params: { password } },
        { callerScope }
      )
    const paired = (deviceId: string, browser?: true): RpcCallerScope => ({
      kind: 'runtime-paired',
      grants: ['desktop-control'],
      browser,
      teamDeviceIds: [deviceId]
    })
    const refused: Record<string, RpcCallerScope | undefined> = {
      member: paired('device-1'),
      admin: paired('device-2'),
      'the owner’s browser': paired('device-3', true),
      'a device paired the old way': paired('owner-cli'),
      'a phone': { kind: 'mobile' },
      'a call without a scope, such as a plugin’s': undefined
    }
    const setupCode = (callerScope: RpcCallerScope | undefined) =>
      dispatcher.dispatch(
        { id: '1', authToken: '', method: 'team.owner.setupCode' },
        { callerScope }
      )
    for (const [who, scope] of Object.entries(refused)) {
      expect((await reset(scope)).ok, who).toBe(false)
      expect((await setupCode(scope)).ok, who).toBe(false)
    }
    expect((await reset({ kind: 'owner' }, 'short')).ok).toBe(false)
    expect((await reset({ kind: 'owner' }, ' '.repeat(12))).ok).toBe(false)
    expect(store.listSessions(owner.id)).toHaveLength(1)
    expect(revoked).toEqual([])

    expect(await reset({ kind: 'owner' })).toMatchObject({
      ok: true,
      result: { owner: { email: 'owner@example.com', displayName: 'Owner' } }
    })
    expect(store.listSessions(owner.id)).toEqual([])
    expect(store.userIdForDevice('device-3')).toBeNull()
    expect(revoked).toEqual(['device-3'])
    expect(store.listAudit({ limit: 1 })).toMatchObject([
      { action: 'team.owner.password_reset', targetId: owner.id }
    ])
    await expect(ownerSignIn('owner-password')).rejects.toThrow('do not match')
    expect((await ownerSignIn('new-owner-password')).user.role).toBe('owner')
  })
})
