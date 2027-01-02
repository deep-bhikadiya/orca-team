import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { activeChatMoves } from './chat-moves'
import type { ProjectsNow } from './ended-projects'
import { TeamAccounts } from './team-accounts'
import { resetProjectHome } from './project-home-reset'
import { prepareCodexAccounts, preparePersonHome } from './team-homes'
import { mirrorTranscripts } from './transcript-mirror'

const opened = vi.hoisted(() => ({ folders: Array.of<string>(), closed: '', runs: 0 }))
const team = vi.hoisted(() => ({ people: ['u1'], bots: Array.of<string>(), isActive: true }))
const codex = vi.hoisted(() => ({ ids: ['one'], onAdded: async () => {} }))

vi.mock('./team-homes', () => ({
  openWayToHomes: async () => {},
  prepareCodexAccounts: vi.fn(async () => {}),
  preparePersonHome: vi.fn(async () => ({ isNew: false })),
  setBotAccounts: () => {}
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
  },
  replaceFile: async () => {}
}))
vi.mock('./account-commands', () => ({ runAccountCommand: async () => '' }))
vi.mock('./project-home-reset', () => ({ resetProjectHome: vi.fn(async () => {}) }))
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
    constructor(
      private readonly deps: {
        projectAccount: (project: string) => Promise<number>
        ended: (folders: [], projects: ProjectsNow) => Promise<void>
      }
    ) {}
    openFor = () => opened.folders
    staysClosed = (project: string) => project === opened.closed
    openAround = async () => undefined
    settled = async () => {}
    sync = async () => {
      opened.runs += 1
      await Promise.all([this.deps.projectAccount('p1'), this.deps.projectAccount('p1')])
      await this.deps.ended([], { listed: new Set(['p1']), unsettled: new Set() })
    }
  }
}))

const MIAS_CHATS = '/home/orca/orca/no-project/u1/threads'
const CHAT = '11111111-1111-4111-8111-111111111111'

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
      listProjectAccounts: async () => [
        { projectId: 'app', uid: 30_002 },
        { projectId: 'no-project:u1', uid: 30_003 }
      ]
    },
    directory: {
      activeUserIdsFor: () => team.people,
      isBotHome: (project) => project !== undefined && team.bots.includes(project),
      botPerson: () => ({ ...mia, status: team.isActive ? 'active' : 'suspended' }),
      noteOwnChats: () => {},
      ready: Promise.resolve(),
      owner: () => undefined,
      terminalOwner: (handle) => (handle === 'chat' ? mia : undefined),
      user: () => mia
    },
    projectFolders: async () => [],
    workspaceFolder: (project) =>
      project === `folder:${CHAT}` ? `${MIAS_CHATS}/${CHAT}` : undefined,
    userDataPath: '/nowhere',
    onStopped: () => {},
    onFolderOpened: () => {}
  })
}

it("sets up each home once when updates overlap, a project's as completely as a person's", async () => {
  const accounts = teamAccounts()
  await Promise.all([accounts.sync(), accounts.sync()])
  expect(vi.mocked(preparePersonHome).mock.calls).toEqual([
    [20_001, ['one']],
    [59_999, ['one']],
    [30_001, ['one']]
  ])
  expect(vi.mocked(mirrorTranscripts).mock.calls).toEqual([[20_001], [30_001]])
  expect(accounts.accountOf('u1')).toBe(20_001)

  await codex.onAdded()
  expect(vi.mocked(prepareCodexAccounts).mock.calls).toEqual([
    [59_999, ['one']],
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

it("gives a chat without a project its person's account for those, and only its own folder", async () => {
  const accounts = teamAccounts()
  await accounts.loadProjectAccounts()
  expect(accounts.accountOfProject(`folder:${CHAT}`)).toBe(30_003)
  opened.folders = []
  expect(await accounts.openFolders(`folder:${CHAT}`)).toEqual([])
  opened.folders = ['/home/orca/orca/no-project/u1']
  expect(await accounts.openFolders(`folder:${CHAT}`)).toEqual([`${MIAS_CHATS}/${CHAT}`])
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

it('lets no chat start with what somebody who lost the project may have left in its home', async () => {
  vi.spyOn(console, 'warn').mockImplementationOnce(() => {})
  const accounts = teamAccounts()
  opened.folders = ['/workspaces/p1']
  team.people = ['u1', 'u2']
  await accounts.sync()
  expect(await accounts.chatAccount('p1')).toBe(30_001)
  team.people = ['u1']
  const reset = Promise.withResolvers<void>()
  vi.mocked(resetProjectHome).mockReturnValueOnce(reset.promise)
  const started = vi.fn()
  const start = accounts.chatAccount('p1').then(started)
  await vi.advanceTimersByTimeAsync(1_000)
  expect(resetProjectHome).toHaveBeenCalledTimes(1)
  expect(started).not.toHaveBeenCalled()
  reset.resolve()
  await start
  expect(started).toHaveBeenCalledWith(30_001)

  // One that got its account a moment before somebody left.
  team.people = []
  vi.mocked(resetProjectHome).mockRejectedValueOnce(new Error('the disk is full'))
  const folder = '/workspaces/p1'
  await expect(accounts.readyFolder(folder, 30_001)).rejects.toThrow('not open yet')
  await vi.advanceTimersByTimeAsync(15_000)
  await accounts.readyFolder(folder, 30_001)
  expect(resetProjectHome).toHaveBeenCalledTimes(3)
  team.people = ['u1']
})

it('leaves a bot at work when an admin comes or goes, and ends its work when its person does', async () => {
  const accounts = teamAccounts()
  opened.folders = ['/home/orca/orca/bots/pip']
  team.bots = ['p1']
  team.people = ['u1', 'admin']
  await accounts.sync()
  team.people = ['u1']
  await accounts.sync()
  team.people = ['u1', 'another']
  await accounts.sync()
  expect(resetProjectHome).not.toHaveBeenCalled()
  team.isActive = false
  await accounts.sync()
  expect(resetProjectHome).toHaveBeenCalledTimes(1)
  Object.assign(team, { people: ['u1'], bots: [], isActive: true })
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
