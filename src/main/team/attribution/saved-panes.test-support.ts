// A server that has a small team, with the real file of the team, the real list that the server works with and the
// real step that starts a terminal: what the tests of saved tabs begin with.
import { expect } from 'vitest'
import { runWithActiveRpcCaller } from '../../runtime/rpc/callers/active-call'
import { TeamDirectory, setActiveTeamDirectory } from '../authz/team-directory'
import { TeamStore } from '../store/team-store'
import { TEAM_STORE_OPS, type TeamStoreRemote } from '../store/team-store-ops'
import { reloadTeamDirectory } from '../team-mode'
import { laptopOf } from './signed-in-team.test-support'
import { setTeamStartRecorder, withTeamAttribution } from './team-attribution'
import { startSavedPane } from './team-saved-panes'
import { recordTeamStarts } from './team-start-records'

export const PANE = {
  worktreeId: 'shop::/work/shop',
  leafId: '33333333-3333-4333-8333-333333333333'
}
export const OTHER_PANE = { ...PANE, leafId: '44444444-4444-4444-8444-444444444444' }
export const THEIRS = "This is another person's session. Ask a team admin for access."

export type Name = 'olivia' | 'sam' | 'mia' | 'ben'

export const as = <T>(name: Name, run: () => T): T => runWithActiveRpcCaller(laptopOf(name), run)

/** Whom Orca starts a terminal for. */
export const start = (handle: string, pane: object = PANE): string | undefined =>
  withTeamAttribution<{ env?: Record<string, string>; preAllocatedHandle: string }>({
    ...pane,
    preAllocatedHandle: handle
  }).env?.ORCA_TEAM_USER_ID

/** Opens the saved tab: whom its terminal runs as, and whether the opener has a say in what it runs. */
export const reopen = (handle: string) =>
  startSavedPane(PANE, async ({ mayUse }) => ({ runsAs: start(handle), mayUse }))

export class SavedTeam {
  /** While the disk is full, no start can be written into the team's file. */
  isFull = false
  directory = new TeamDirectory()
  private clock = 1_000
  readonly store = TeamStore.open(':memory:', () => (this.clock += 1))
  readonly id = {
    olivia: this.join('olivia', 'owner'),
    sam: this.join('sam', 'admin'),
    mia: this.join('mia', 'member'),
    ben: this.join('ben', 'member')
  }

  private join(name: Name, role: 'owner' | 'admin' | 'member'): string {
    const email = `${name}@example.com`
    const { id: userId } = this.store.createUser({ email, displayName: name, role })
    this.store.linkDevice({ userId, deviceId: `${name}-laptop` })
    if (role === 'member') {
      this.store.grantProjectAccess({ userId, projectId: 'shop', level: 'use' })
    }
    return userId
  }

  /** The file as the server's code reaches it. */
  file(): TeamStoreRemote {
    const { store } = this
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: test stand-in for the worker; each op calls the same store method.
    return Object.fromEntries(
      TEAM_STORE_OPS.map((op) => [
        op,
        async (...args: unknown[]) => {
          if (this.isFull && op === 'recordTerminalOwner') {
            throw new Error('disk full')
          }
          // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: forwards the op's own arguments.
          return (store[op] as (...a: unknown[]) => unknown).apply(store, args)
        }
      ])
    ) as TeamStoreRemote
  }

  /** The server as it is after a start: all it knows is what the team's file says. */
  async startServer(): Promise<void> {
    this.directory = new TeamDirectory()
    await this.reload()
    recordTeamStarts(this.directory, this.file())
    setActiveTeamDirectory(this.directory)
  }

  async reload(): Promise<void> {
    await reloadTeamDirectory(this.directory, this.file())
  }

  /** What each member may do with a terminal, by the server's list and by the team's file. */
  async access(handle: string): Promise<Partial<Record<Name | 'owner', string | null>>> {
    const saved = new TeamDirectory()
    await reloadTeamDirectory(saved, this.file())
    const [now, later] = [this.directory, saved].map((list) => ({
      owner: list.terminalOwner(handle)?.displayName,
      mia: list.terminalAccess(this.id.mia, handle),
      ben: list.terminalAccess(this.id.ben, handle)
    }))
    expect(now).toEqual(later)
    expect(this.directory.wasAnothersPane(PANE.leafId)).toBe(saved.wasAnothersPane(PANE.leafId))
    return now!
  }

  async share(handle: string, level: 'view' | 'control'): Promise<void> {
    this.store.grantSessionAccess({ userId: this.id.ben, agentSessionId: handle, level })
    await this.reload()
  }

  startsInLog(): string[] {
    const name = (userId: string | null): string | undefined =>
      this.store.listUsers().find((user) => user.id === userId)?.displayName
    return this.store
      .listAudit()
      .filter(({ action }) => action === 'terminal.started')
      .map(({ actorUserId, targetId }) => `${name(actorUserId)} for ${name(targetId)}`)
      .toReversed()
  }

  close(): void {
    setTeamStartRecorder(null)
    setActiveTeamDirectory(null)
    this.store.dispose()
  }
}
