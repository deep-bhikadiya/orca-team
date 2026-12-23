import {
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rename,
  rm,
  symlink,
  writeFile
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { FolderAccount } from './folder-account-list'
import { assignFolders } from './folder-assignment'
import { KeptFolders } from './kept-folders'
import { withoutDeleted } from './project-folders-on-disk'
import type { TeamProjectFolder } from './team-folder-plan'
import { TeamProjectFolders } from './team-project-folders'

const ACCOUNTS: Record<string, number> = { a: 30_001, b: 30_002, c: 30_003 }

describe('a folder that had an account', () => {
  let home: string
  let root: string
  let file: string
  let projects: TeamProjectFolder[]
  let listed: FolderAccount[]
  let shut: string[]
  /** The access each folder was last given. */
  let access: Map<string, string>
  let people: Record<string, number[]>
  let folders: TeamProjectFolders

  const at = (path: string): string => join(root, path)
  const own = (project: string, path: string) => ({ project, path: at(path), own: true })
  const worktree = (project: string, path: string) => ({ project, path: at(path), own: false })
  const accounts = (): Record<string, number> =>
    Object.fromEntries(listed.map(({ path, account }) => [path.slice(root.length + 1), account]))

  /** The server as it is after a restart: all it knows is on disk. */
  function restarted(
    list: () => Promise<FolderAccount[]> = async () => listed
  ): TeamProjectFolders {
    shut = []
    access = new Map()
    return new TeamProjectFolders({
      folders: async () => projects,
      accountsFor: (project) => people[project] ?? [20_001],
      peopleFor: (project) => [`person-of-${project}`],
      listers: () => ({ all: [], people: [20_001] }),
      projectAccount: async (project) => ACCOUNTS[project] ?? 0,
      kept: new KeptFolders(file, list),
      list: async (next) => void (listed = [...next]),
      ended: async () => {},
      opened: () => {},
      roots: [root],
      shelves: [at('worktrees')],
      serverHome: home,
      run: async (_file, args) => {
        if (args[0] === '--set') {
          const path = String(args.at(-1)).slice(root.length + 1)
          access.set(path, String(args[1]))
          if (!args[1]?.includes('u:20001:')) {
            shut.push(path)
          }
        }
        return ''
      }
    })
  }

  beforeEach(async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    home = await realpath(await mkdtemp(join(tmpdir(), 'orca-team-kept-')))
    root = join(home, 'orca')
    file = join(home, 'data', 'kept-folders.json')
    for (const path of ['a/sub', 'b', 'group/c', 'worktrees/b/x']) {
      await mkdir(at(path), { recursive: true })
    }
    projects = [own('a', 'a'), own('b', 'b'), worktree('b', 'worktrees/b/x')]
    listed = []
    people = {}
    folders = restarted()
    await folders.sync()
    shut = []
  })
  afterEach(async () => {
    vi.restoreAllMocks()
    await rm(home, { recursive: true, force: true })
  })

  it('keeps it when it is mixed up with another project', async () => {
    projects.push(own('c', 'a/sub'))
    await folders.sync()
    expect(shut).toEqual(['a'])
    expect(folders.openFor('a')).toEqual([])
    expect(accounts()).toEqual({ a: 30_001, b: 30_002, 'worktrees/b/x': 30_002 })
    projects.pop()
    await folders.sync()
    expect(folders.openFor('a')).toEqual([at('a')])
  })

  it('gives a folder that was mixed up from the start an account too', async () => {
    projects.push(own('c', 'group/c'), own('a', 'group'))
    await folders.sync()
    expect(accounts()).toMatchObject({ 'group/c': 30_003, group: 30_001 })
  })

  it('keeps it closed once its project is removed, also after a restart', async () => {
    projects = projects.filter(({ project }) => project !== 'a')
    await folders.sync()
    expect(shut).toEqual(['a'])
    expect(folders.openFor('a')).toEqual([])
    // Whatever the disk still allows, it is shut again, without the list to go by.
    folders = restarted(async () => [])
    await folders.sync()
    expect(shut).toContain('a')
    expect(accounts()).toEqual({ a: 30_001, b: 30_002, 'worktrees/b/x': 30_002 })
    expect(JSON.parse(await readFile(file, 'utf8'))).toContainEqual({
      path: at('a'),
      account: 30_001,
      project: 'a',
      hadAccess: ['person-of-a'],
      ownedByServer: true
    })
  })

  it('lets only the people of its project in once the project no longer names it, also after a restart', async () => {
    await mkdir(at('a2'))
    projects = [own('a', 'a2'), own('b', 'b')]
    people = { a: [20_001, 20_002] }
    await folders.sync()
    expect(access.get('a')).toContain('u:20001:rwx,u:20002:rwx,')
    people = { a: [20_001] }
    await folders.sync()
    expect(access.get('a')).not.toContain('u:20002:')
    // Git may just have been too slow to name a worktree: nobody working there is stopped.
    expect(shut).not.toContain('worktrees/b/x')
    expect(folders.openFor('b')).toContain(at('worktrees/b/x'))
    people = { a: [] }
    folders = restarted()
    await folders.sync()
    expect(access.get('a')).toContain('u:30001:')
    expect(access.get('a')).not.toContain('u:20001:')
    // Another project's now.
    projects = [own('a', 'a2'), own('c', 'a')]
    await folders.sync()
    expect(folders.openFor('a')).toEqual([at('a2')])
    expect(accounts()).toMatchObject({ a: 30_003 })
  })

  it('gives a new project nothing of a removed one whose folder the server deleted', async () => {
    projects = []
    await folders.sync()
    for (const path of ['a', 'worktrees/b/x']) {
      await rm(at(path), { recursive: true })
    }
    await folders.sync()
    // An account can move its own worktree away and back.
    expect(accounts()).toEqual({ b: 30_002, 'worktrees/b/x': 30_002 })
    const gone = { account: 30_002, project: 'b', hadAccess: [] }
    const servers = { ...gone, path: at('worktrees/one'), ownedByServer: true }
    const own = { ...gone, path: at('worktrees/two'), ownedByServer: false }
    expect(
      await withoutDeleted([servers, own], new Map(), [root], [at('worktrees')], process.getuid?.())
    ).toEqual([own])
  })

  it('goes by the list of accounts while its own file is damaged, and leaves that file alone', async () => {
    projects = projects.filter(({ project }) => project !== 'a')
    await writeFile(file, '[{"path"')
    folders = restarted()
    await folders.sync()
    await folders.sync()
    expect(accounts()).toEqual({ a: 30_001, b: 30_002, 'worktrees/b/x': 30_002 })
    expect(await readFile(file, 'utf8')).toBe('[{"path"')
    // With neither to go by, the list is not replaced with a shorter one.
    folders = restarted(() => Promise.reject(new Error('damaged')))
    listed = []
    await expect(folders.sync()).rejects.toThrow('damaged')
    expect(listed).toEqual([])
  })

  it("closes only a worktree that leads into another project's folder", async () => {
    await rename(at('worktrees/b/x'), at('worktrees/b/moved'))
    await symlink(at('a'), at('worktrees/b/x'))
    projects.push({ project: 'b', path: at('a/sub'), own: false })
    await folders.sync()
    expect(shut).toEqual([])
    expect(folders.openFor('a')).toEqual([at('a')])
    expect(folders.openFor('b')).toEqual([at('b')])
    expect(accounts()).toMatchObject({ a: 30_001, b: 30_002, 'worktrees/b/x': 30_002 })
    // Nor does it get what a removed project left behind.
    projects = projects.filter(({ project }) => project !== 'a')
    await folders.sync()
    expect(shut).toEqual(['a'])
    expect(accounts()).toMatchObject({ a: 30_001 })
    expect(folders.openFor('b')).not.toContain(at('a'))
  })
})

it("gives a worktree in a place like /tmp its project's account, but not the server's own folders", () => {
  const server = 10_001
  const found = { project: 'a', own: false, account: 30_001 }
  const { listed, kept } = assignFolders({
    folders: [
      { ...found, path: '/tmp/x', owner: 20_001 },
      { ...found, path: '/tmp', owner: 0 },
      { ...found, path: '/data', owner: server },
      { ...found, path: '/workspaces', owner: 1000 }
    ],
    accounts: new Map([['a', 30_001]]),
    kept: [],
    roots: ['/workspaces'],
    shelves: [],
    server,
    peopleFor: () => []
  })
  expect(listed.map(({ path, account }) => [path, account])).toEqual([['/tmp/x', 30_001]])
  expect(kept).toEqual(listed)
})
