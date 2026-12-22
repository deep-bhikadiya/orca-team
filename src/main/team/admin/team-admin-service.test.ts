import { afterEach, describe, expect, it } from 'vitest'
import { TeamStore } from '../store/team-store'
import { TEAM_STORE_OPS, type TeamStoreRemote } from '../store/team-store-ops'
import { TeamSignInService } from '../auth/team-sign-in'
import { TeamAdminService } from './team-admin-service'

function remote(store: TeamStore): TeamStoreRemote {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: test stand-in for the worker; each op calls the same store method.
  return Object.fromEntries(
    TEAM_STORE_OPS.map((op) => [
      op,
      // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: forwards the op's own arguments.
      async (...args: unknown[]) => (store[op] as (...a: unknown[]) => unknown).apply(store, args)
    ])
  ) as TeamStoreRemote
}

describe('team administration', () => {
  const stores: TeamStore[] = []
  afterEach(() => stores.splice(0).forEach((store) => store.dispose()))

  async function setUp() {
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
      listPairedDevices: () => [
        { deviceId: 'device-1', name: 'Laptop', scope: 'runtime', pairedAt: 1, lastSeenAt: 2 },
        { deviceId: 'owner-cli', name: 'orca pair', scope: 'runtime', pairedAt: 1, lastSeenAt: 2 }
      ],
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
    const { admin, owner, revoked, join, store } = await setUp()
    const member = await join('member', 'member@example.com')
    const other = await join('member', 'other@example.com')
    expect((await admin.listDevices(member)).map((device) => device.deviceId)).toEqual(['device-1'])
    const all = (await admin.listDevices(owner)).map((device) => device.deviceId)
    expect(all).toEqual(expect.arrayContaining(['device-1', 'device-2', 'owner-cli']))
    await expect(admin.revokeDevice(other, 'device-1')).rejects.toThrow('permission')
    await expect(admin.revokeDevice(member, 'owner-cli')).rejects.toThrow('permission')
    await admin.revokeDevice(member, 'device-1')
    expect(revoked).toEqual(['device-1'])
    const [session] = await admin.listSessions(other)
    await expect(admin.revokeSession(member, session.id)).rejects.toThrow('permission')
    await admin.revokeSession(owner, session.id)
    expect(revoked).toEqual(['device-1', 'device-2'])
    expect(store.listSessions(other.id)).toEqual([])
  })
})
