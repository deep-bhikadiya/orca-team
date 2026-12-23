import { afterEach, describe, expect, it, vi } from 'vitest'
import { OrcaRuntimeService } from '../../runtime/orca-runtime'
import type { RpcCallerScope } from '../../runtime/rpc/callers/rpc-caller-scope'
import { RpcDispatcher } from '../../runtime/rpc/dispatcher'
import { hashTeamPassword, verifyTeamPassword } from '../auth/team-secrets'
import { setTeamDeviceLookup, teamDeviceIdsOf } from '../authz/team-device-ids'
import { TeamDirectory, setActiveTeamDirectory } from '../authz/team-directory'
import { TeamSignInThrottle } from '../http/team-sign-in-throttle'
import { TeamStore } from '../store/team-store'
import { TEAM_STORE_OPS, type TeamStoreRemote } from '../store/team-store-ops'
import { TEAM_ACCOUNT_METHODS } from './team-account-methods'
import { TeamAccountService } from './team-account-service'
import { setTeamRuntime, type TeamRuntime } from './team-runtime'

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

// A browser signs in with a key its first connection forked from the linked device.
const signedInBrowser = { forkedFrom: 'mia-here' }

describe('team account', () => {
  let store: TeamStore
  afterEach(() => {
    vi.useRealTimers()
    setTeamRuntime(null)
    setActiveTeamDirectory(null)
    setTeamDeviceLookup(() => undefined)
    store.dispose()
  })

  async function setUp(callingDevice: { forkedFrom?: string; createdByDeviceId?: string }) {
    store = TeamStore.open(':memory:')
    const member = async (name: string, devices: string[]) => {
      const user = store.createUser({
        email: `${name}@example.com`,
        displayName: name,
        role: 'member',
        passwordHash: await hashTeamPassword('first-password')
      })
      for (const deviceId of devices) {
        store.linkDevice({ deviceId, userId: user.id })
        store.createSession({
          tokenHash: `hash-of-${deviceId}-token`,
          userId: user.id,
          clientKind: 'web',
          expiresAt: Date.UTC(2100, 0),
          deviceId
        })
      }
      return user
    }
    const mia = await member('mia', ['mia-here', 'mia-elsewhere'])
    const other = await member('other', ['other-device'])
    const directory = new TeamDirectory()
    directory.replace(store.listUsers(true), store.listDevices())
    setActiveTeamDirectory(directory)
    const revoked: string[] = []
    const account = new TeamAccountService({
      store: remote(store),
      throttle: new TeamSignInThrottle(),
      revokeDevice: (deviceId) => revoked.push(deviceId),
      reloadDirectory: () => {}
    })
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the methods under test use only these parts.
    setTeamRuntime({ store: remote(store), directory, account } as TeamRuntime)
    const dispatcher = new RpcDispatcher({
      runtime: new OrcaRuntimeService(),
      methods: TEAM_ACCOUNT_METHODS
    })
    const device = { deviceId: 'mia-calling', ...callingDevice }
    setTeamDeviceLookup((id) => (id === device.deviceId ? device : undefined))
    const callerScope: RpcCallerScope = {
      kind: 'runtime-paired',
      grants: [],
      ...teamDeviceIdsOf(device)
    }
    const call = (method: string, params?: unknown) =>
      dispatcher.dispatch({ id: '1', authToken: '', method, params }, { callerScope })
    const change = (currentPassword: string, newPassword = 'second-password') =>
      call('team.account.changePassword', { currentPassword, newPassword })
    const matches = (password: string) =>
      verifyTeamPassword(password, store.getPasswordHash(mia.id))
    return { mia, other, revoked, call, change, matches }
  }

  it('changes the caller’s password and ends their other sign-ins, not this one or anyone else’s', async () => {
    const { mia, other, revoked, change, matches } = await setUp(signedInBrowser)
    expect((await change('first-password')).ok).toBe(true)
    expect(await matches('second-password')).toBe(true)
    expect(revoked).toEqual(['mia-elsewhere'])
    expect(store.listSessions(mia.id).map((session) => session.deviceId)).toEqual(['mia-here'])
    expect(store.userIdForDevice('mia-here')).toBe(mia.id)
    expect(store.userIdForDevice('mia-elsewhere')).toBeNull()
    expect(store.listSessions(other.id)).toHaveLength(1)
  })

  it('refuses a wrong current password, and even the right one after ten wrong guesses at once', async () => {
    const { mia, revoked, change, matches } = await setUp(signedInBrowser)
    const guesses = await Promise.all(Array.from({ length: 12 }, () => change('a-wrong-guess')))
    expect(guesses.every((guess) => !guess.ok)).toBe(true)
    expect(store.listAudit({ personId: mia.id })).toHaveLength(10)
    expect((await change('first-password')).ok).toBe(false)
    expect(await matches('first-password')).toBe(true)
    expect(revoked).toEqual([])
  })

  it('signs out the calling device on the server and leaves the person’s others alone', async () => {
    vi.useFakeTimers()
    const { mia, revoked, call } = await setUp(signedInBrowser)
    expect((await call('team.account.signOut')).ok).toBe(true)
    expect(store.userIdForDevice('mia-here')).toBeNull()
    expect(store.userIdForDevice('mia-elsewhere')).toBe(mia.id)
    expect(store.listSessions(mia.id).map((session) => session.deviceId)).toEqual(['mia-elsewhere'])
    vi.runAllTimers()
    expect(revoked).toEqual(['mia-here'])
  })

  it('signs out a computer paired from another one, and leaves that one signed in', async () => {
    vi.useFakeTimers()
    const { mia, revoked, call } = await setUp({ createdByDeviceId: 'mia-here' })
    expect((await call('team.account.signOut')).ok).toBe(true)
    expect(store.userIdForDevice('mia-here')).toBe(mia.id)
    vi.runAllTimers()
    expect(revoked).toEqual(['mia-calling'])
  })
})
