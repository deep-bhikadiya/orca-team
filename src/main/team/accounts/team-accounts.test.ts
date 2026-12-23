import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { activeChatMoves } from './chat-moves'
import { TeamAccounts } from './team-accounts'
import { prepareCodexAccounts, preparePersonHome } from './team-homes'
import { mirrorTranscripts } from './transcript-mirror'

const opened = vi.hoisted(() => ({ folders: Array.of<string>(), closed: '', runs: 0 }))
const codex = vi.hoisted(() => ({ ids: ['one'], onAdded: async () => {} }))

vi.mock('./team-homes', () => ({
  openWayToHomes: async () => {},
  prepareCodexAccounts: vi.fn(async () => {}),
  preparePersonHome: vi.fn(async () => ({ isNew: false }))
}))
vi.mock('./transcript-mirror', () => ({
  adoptServerTranscripts: async () => {},
  mirrorTranscripts: vi.fn(async () => {})
}))
vi.mock('./shared-sign-ins', () => ({ shareSignIns: async () => {} }))
vi.mock('./server-tools', () => ({ publishServerTools: async () => {} }))
vi.mock('./folder-account-list', () => ({
  listedFolderAccounts: async () => [],
  writeFolderAccounts: async () => {}
}))
vi.mock('./kept-folders', () => ({
  KeptFolders: class {
    load = async () => []
    keep = async () => {}
  }
}))
vi.mock('./added-accounts', () => ({
  AddedAccounts: class {
    constructor(_userDataPath: string, onAdded: () => Promise<void>) {
      codex.onAdded = onAdded
    }
    share = async () => {}
    codexIds = () => codex.ids
  }
}))

vi.mock('./team-project-folders', () => ({
  TeamProjectFolders: class {
    constructor(private readonly deps: { projectAccount: (project: string) => Promise<number> }) {}
    openFor = () => opened.folders
    staysClosed = (project: string) => project === opened.closed
    settled = async () => {}
    sync = async () => {
      opened.runs += 1
      await Promise.all([this.deps.projectAccount('p1'), this.deps.projectAccount('p1')])
    }
  }
}))

const mia = {
  id: 'u1',
  role: 'owner' as const,
  status: 'active' as const,
  displayName: 'Mia',
  email: 'mia@example.com',
  gitName: null,
  gitEmail: null
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

function teamAccounts(): TeamAccounts {
  return new TeamAccounts({
    store: {
      ensureUserAccounts: async () => [{ userId: 'u1', uid: 20_001 }],
      ensureProjectAccount: async () => 30_001,
      listProjectAccounts: async () => [{ projectId: 'app', uid: 30_002 }]
    },
    directory: {
      activeUserIdsFor: () => ['u1'],
      owner: () => undefined,
      terminalOwner: (handle) => (handle === 'chat' ? mia : undefined),
      user: () => mia
    },
    projectFolders: async () => [],
    userDataPath: '/nowhere',
    onStopped: () => {}
  })
}

it("sets up each home once when updates overlap, a project's as completely as a person's", async () => {
  const accounts = teamAccounts()
  await Promise.all([accounts.sync(), accounts.sync()])
  expect(vi.mocked(preparePersonHome).mock.calls).toEqual([
    [20_001, ['one']],
    [30_001, ['one']]
  ])
  expect(vi.mocked(mirrorTranscripts).mock.calls).toEqual([[20_001], [30_001]])
  expect(accounts.accountOf('u1')).toBe(20_001)

  await codex.onAdded()
  expect(vi.mocked(prepareCodexAccounts).mock.calls).toEqual([
    [20_001, ['one']],
    [30_001, ['one']]
  ])
})

it("knows whose account Git runs under before the project's home is ready", async () => {
  const accounts = teamAccounts()
  await accounts.loadProjectAccounts()
  expect(accounts.projectOfAccount(30_002)).toBe('app')
  expect(accounts.accountOfProject('app')).toBe(30_002)
  expect(preparePersonHome).not.toHaveBeenCalled()
})

it('gives a chat its account once the home and the folder of its project are ready', async () => {
  const accounts = teamAccounts()
  opened.folders = []
  // The saved number alone is not enough: nothing may start in a home that isn't there.
  await accounts.loadProjectAccounts()
  expect(await accounts.chatAccount('p1')).toBeUndefined()
  opened.folders = ['/workspaces/p1']
  expect(await accounts.chatAccount('app')).toBeUndefined()
  expect(await accounts.chatAccount('p1')).toBe(30_001)
})

it('says at once that the folder of a chat never opens', async () => {
  const accounts = teamAccounts()
  opened.folders = []
  opened.closed = 'folder:both'
  opened.runs = 0
  expect(await accounts.chatAccount('folder:both')).toBe('closed')
  expect(opened.runs).toBe(0)
})

it("opens a project whose conversations can't be followed yet, and tries that again", async () => {
  vi.spyOn(console, 'warn').mockImplementationOnce(() => {})
  const accounts = teamAccounts()
  vi.mocked(mirrorTranscripts).mockImplementation(async (uid) => {
    if (uid === 30_001 && vi.mocked(mirrorTranscripts).mock.calls.length < 3) {
      throw new Error('too many files are watched')
    }
  })
  await accounts.sync()
  await vi.advanceTimersByTimeAsync(15_000)
  expect(vi.mocked(mirrorTranscripts).mock.calls).toEqual([[20_001], [30_001], [30_001]])
})

it("does not take a chat's conversation for someone else's while its starter's home is not ready", async () => {
  vi.spyOn(console, 'warn').mockImplementationOnce(() => {})
  vi.mocked(preparePersonHome).mockRejectedValueOnce(new Error('setfacl failed'))
  await teamAccounts().sync()
  const moves = activeChatMoves()
  await expect(moves?.allowedOwners('chat', 30_001)).rejects.toThrow('not ready')
  await expect(moves?.allowedOwners('nobody', 30_001)).resolves.toMatchObject({ earlier: [] })
  await vi.advanceTimersByTimeAsync(15_000)
  await expect(moves?.allowedOwners('chat', 30_001)).resolves.toMatchObject({ earlier: [20_001] })
})
