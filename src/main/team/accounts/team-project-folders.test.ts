import { mkdirSync, mkdtempSync, realpathSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CLOSED_SHELVES } from './account-launch'
import { FolderLists, planFolderLists } from './folder-lists'
import type { KeptFolder } from './kept-folders'
import { planTeamFolders } from './team-folder-plan'
import { TeamProjectFolders, type TeamProjectFoldersDeps } from './team-project-folders'

describe('planTeamFolders', () => {
  const plan = (...folders: [string, string][]) =>
    planTeamFolders(
      folders.map(([project, path]) => ({ project, path, own: true })),
      ['/workspaces', '/home/orca/orca'],
      ['/home/orca/orca/projects', '/home/orca/orca/workspaces']
    )

  it('gates a project and its worktrees, and lets people pass the folders above', () => {
    const { gates, closed } = plan(
      ['a', '/home/orca/orca/projects/a'],
      ['a', '/home/orca/orca/projects/a/.worktrees/x'],
      ['a', '/home/orca/orca/workspaces/a/y']
    )
    expect(closed).toEqual([])
    expect(gates.map((gate) => gate.path)).toEqual([
      '/home/orca/orca/projects/a',
      '/home/orca/orca/workspaces/a/y'
    ])
    expect(gates[1]?.passThrough).toEqual([
      '/home/orca/orca',
      '/home/orca/orca/workspaces/a',
      '/home/orca/orca/workspaces'
    ])
  })

  it("keeps closed what isn't a project's own folder", () => {
    for (const path of ['/data', '/home/orca/.claude', '/workspaces', '/workspacesx/a', '/']) {
      expect(plan(['a', path])).toMatchObject({ gates: [], closed: [{ path }] })
    }
    // One project around another would open the inner one to the outer one's people.
    expect(plan(['a', '/workspaces/a'], ['b', '/workspaces/a/b']).gates).toEqual([])
  })

  it("opens a project although a folder that holds everyone's projects was added as one too", () => {
    const around = ['/home/orca', '/home/orca/orca', '/home/orca/orca/projects', '/workspaces']
    const { gates, closed } = plan(
      ...around.map((path): [string, string] => [path, path]),
      ['a', '/home/orca/orca/projects/a'],
      ['b', '/workspaces/b']
    )
    expect(gates.map((gate) => gate.path)).toEqual(['/home/orca/orca/projects/a', '/workspaces/b'])
    expect(closed.map((folder) => folder.path)).toEqual(around)
  })
})

describe('planFolderLists', () => {
  it("shows a project's worktrees to its people, and everyone's projects only to those who have all", async () => {
    const orca = realpathSync(mkdtempSync(join(tmpdir(), 'orca-team-lists-')))
    const shelves = [join(orca, 'projects'), join(orca, 'workspaces')]
    const folders = [
      { project: 'a', path: 'projects/a' },
      { project: 'a', path: 'workspaces/a/x' },
      { project: 'b', path: 'workspaces/b/x' },
      { project: 'a', path: 'workspaces/both/a' },
      { project: 'b', path: 'workspaces/both/b' },
      { project: 'a', path: 'workspaces/old/a' },
      { project: 'a', path: 'workspaces/deep/er/a' }
    ].map(({ project, path }) => ({ project, path: join(orca, path), own: true }))
    for (const { path } of folders) {
      mkdirSync(path, { recursive: true })
    }
    // Left by a project that is no longer on the server.
    mkdirSync(join(orca, 'workspaces/old/secret-plan'))
    const lists = await planFolderLists(
      planTeamFolders(folders, [orca], shelves),
      shelves,
      [1],
      (project) => (project === 'a' ? [1, 2] : [1])
    )
    rmSync(orca, { recursive: true })
    expect(
      Object.fromEntries([...lists].map(([path, who]) => [path.slice(orca.length), who]))
    ).toEqual({
      '': [1],
      '/projects': [1],
      '/workspaces': [1],
      '/workspaces/a': [1, 2],
      '/workspaces/b': [1],
      '/workspaces/both': [1],
      '/workspaces/old': [1]
    })
  })

  it('leaves a folder alone once it is a project itself', async () => {
    const folder = realpathSync(mkdtempSync(join(tmpdir(), 'orca-team-lists-')))
    const commands: string[] = []
    const lists = new FolderLists(async (_file, args) => {
      commands.push(args.slice(0, -2).join(' '))
      return ''
    })
    await lists.apply(new Map([[folder, [1]]]), [1, 2], new Set())
    await lists.apply(new Map(), [1, 2], new Set([folder]))
    expect(commands.splice(0)).toEqual(['-x u:2 -m u:1:r-x,g::---,m::rwx,o::--x'])
    await lists.apply(new Map([[folder, [1]]]), [1, 2], new Set())
    await lists.apply(new Map(), [1, 2], new Set())
    rmSync(folder, { recursive: true })
    expect(commands.at(-1)).toBe('-x u:1,u:2')
  })
})

describe('TeamProjectFolders', () => {
  const dirs: string[] = []
  afterEach(() => {
    for (const dir of dirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true })
    }
    CLOSED_SHELVES.splice(1)
  })

  it("opens a bot's home to its person and its own account, and shows nobody whose bots there are", async () => {
    const home = realpathSync(mkdtempSync(join(tmpdir(), 'orca-team-bots-')))
    dirs.push(home)
    const root = join(home, 'orca')
    const bots = join(root, 'bots')
    CLOSED_SHELVES.push(bots)
    const made = [join(bots, 'pip'), join(bots, 'kit')]
    made.forEach((path) => mkdirSync(path, { recursive: true }))
    const [admin, mia, ben] = [20_001, 20_002, 20_003]
    const rights: string[] = []
    await new TeamProjectFolders({
      folders: async () => made.map((path) => ({ project: path, path, own: true })),
      accountsFor: (project) => [admin, project === made[0] ? mia : ben],
      peopleFor: () => [],
      kept: { load: async () => [], keep: async () => {} },
      listers: () => ({ all: [admin], people: [admin, mia, ben] }),
      projectAccount: async (project) => (project === made[0] ? 30_001 : 30_002),
      list: async () => {},
      ended: async () => {},
      opened: () => {},
      roots: [root],
      shelves: [bots],
      serverHome: home,
      run: async (_file, args) => {
        const given = args.join(' ').match(/(?<!d:)\bu:\d+:\S\S\S/g) ?? []
        if (given.length > 0) {
          rights.push(`${args.at(-1)?.slice(root.length)} ${given.join(' ')}`)
        }
        return ''
      }
    }).sync()
    expect(rights).toEqual([
      '/bots/pip u:20001:rwx u:20002:rwx u:30001:rwx',
      '/bots/kit u:20001:rwx u:20003:rwx u:30002:rwx',
      ' u:20001:r-x'
    ])
    expect(statSync(bots).mode & 0o777).toBe(0o711)
  })

  it('shuts a new folder before opening what is in it, then follows who has access', async () => {
    const home = realpathSync(mkdtempSync(join(tmpdir(), 'orca-team-folders-')))
    dirs.push(home)
    const root = join(home, 'orca')
    const path = join(root, 'a')
    mkdirSync(path, { recursive: true })
    mkdirSync(join(home, 'secrets'), { mode: 0o755 })
    let people = [20_001, 20_002]
    let admins = [20_001]
    let breaks = ''
    let unsettled: string[] = []
    const projects = [{ project: 'a', path, own: true }]
    let kept: KeptFolder[] = []
    const commands: string[] = []
    const unreachable: string[] = []
    const deps: TeamProjectFoldersDeps = {
      folders: async () => projects,
      accountsFor: () => people,
      peopleFor: () => [],
      kept: { load: async () => kept, keep: async (folders) => void (kept = folders) },
      listers: () => ({ all: admins, people: [20_001, 20_002] }),
      projectAccount: async () => 30_001,
      list: async (listed) => void commands.push(`list ${listed.map((one) => one.account).join()}`),
      ended: async (_folders, projects) => void (unsettled = [...projects.unsettled]),
      opened: (project) => void commands.push(`opened ${project}`),
      roots: [root],
      shelves: [join(root, 'worktrees')],
      serverHome: home,
      run: async (file, args) => {
        if (args.includes('-x')) {
          commands.push(`${args.at(-1)?.slice(home.length)} ${args.slice(0, -2).join(' ')}`)
          if (args.at(-1) === breaks) {
            breaks = ''
            throw new Error('busy')
          }
          return ''
        }
        if (args[0] === '--set' && (statSync(dirname(args.at(-1)!)).mode & 1) === 0) {
          unreachable.push(args.at(-1)!)
        }
        if (breaks && file.endsWith(breaks)) {
          breaks = ''
          throw new Error('busy')
        }
        const gate = args[0] === '--set' ? (args[1]?.match(/u:\d+:rwx/g) ?? []).join(' ') : ''
        commands.push(`${file.split('/').pop()} ${gate}`.trim())
        return ''
      }
    }
    const folders = new TeamProjectFolders(deps)
    await folders.sync()
    expect(folders.openFor('a')).toEqual([path])
    expect(folders.staysClosed('a')).toBe(false)
    expect(commands.splice(0)).toEqual([
      'list 30001',
      ' -x u:20001,u:20002',
      '/orca -x u:20001,u:20002',
      'setfacl',
      'find',
      'setfacl u:20001:rwx u:20002:rwx u:30001:rwx',
      'opened a',
      '/orca/worktrees -x u:20001,u:20002',
      '/orca/worktrees -x u:20002 -m u:20001:r-x,g::---,m::rwx,o::--x',
      '/orca -x u:20002 -m u:20001:r-x,g::---,m::rwx,o::--x'
    ])
    expect(statSync(home).mode & 0o777).toBe(0o711)
    expect(statSync(join(home, 'secrets')).mode & 0o777).toBe(0o700)
    // Ready for a first worktree.
    expect(statSync(join(root, 'worktrees')).mode & 0o777).toBe(0o711)

    await folders.sync()
    expect(commands.splice(0)).toEqual(['list 30001'])
    people = [20_002]
    admins = []
    await Promise.all([folders.sync(), folders.sync()])
    expect(commands).toContain('setfacl u:20002:rwx u:30001:rwx')
    expect(commands).toContain('/orca -x u:20001,u:20002 -m g::---,m::rwx,o::--x')

    // Removed and made again: it is opened again, whatever number the disk gives it.
    commands.length = 0
    expect(await folders.openAround(join(path, 'src'))).toEqual({ path, project: 'a' })
    rmSync(path, { recursive: true })
    mkdirSync(path)
    expect(await folders.openAround(path)).toBeUndefined()
    breaks = '/find'
    await expect(folders.sync()).rejects.toThrow('1 project folders')
    // Shut, so its account can't look through it for links from outside.
    expect(folders.openFor('a')).toEqual([])
    await folders.sync()
    expect(commands).toContain('setfacl u:20002:rwx u:30001:rwx')
    expect(await folders.openAround(path)).toBeDefined()

    // The way to a new folder could not be made: the next run makes it.
    const side = join(root, 'side')
    mkdirSync(join(side, 'b'), { recursive: true })
    projects.push({ project: 'a', path: join(side, 'b'), own: true })
    breaks = side
    await expect(folders.sync()).rejects.toThrow('1 project folders')
    // Somebody who lost the project may still get in, so its account is not cleared yet.
    expect(unsettled).toEqual(['a'])
    expect(statSync(side).mode & 0o777).not.toBe(0o711)
    await folders.sync()
    expect(unsettled).toEqual([])
    expect(statSync(side).mode & 0o777).toBe(0o711)

    // One around another project never opens, and closes that one too.
    projects.push({ project: 'around', path: side, own: true })
    await folders.sync()
    expect(folders.staysClosed('around')).toBe(true)
    projects.pop()
    await folders.sync()
    expect(folders.staysClosed('around')).toBe(false)

    // After a restart: a project's account must reach its worktree to open it.
    mkdirSync(join(root, 'side2', 'c'), { recursive: true })
    projects.push({ project: 'a', path: join(root, 'side2', 'c'), own: true })
    await new TeamProjectFolders(deps).sync()
    expect(unreachable).toEqual([])
  })

  it('opens what an agent made in its own worktree as its account, and keeps private files closed', async () => {
    const home = realpathSync(mkdtempSync(join(tmpdir(), 'orca-team-worktree-')))
    dirs.push(home)
    const path = join(home, 'orca', 'a')
    mkdirSync(path, { recursive: true })
    const agent = process.getuid?.() ?? 0
    const commands: string[] = []
    const folders = new TeamProjectFolders({
      folders: async () => [{ project: 'a', path, own: true }],
      accountsFor: () => [20_001],
      peopleFor: () => [],
      kept: { load: async () => [], keep: async () => {} },
      listers: () => ({ all: [], people: [] }),
      projectAccount: async () => agent,
      list: async () => {},
      ended: async () => {},
      opened: () => {},
      roots: [join(home, 'orca')],
      shelves: [],
      serverHome: home,
      run: async (file, args) => {
        commands.push([file, ...args].join(' '))
        return ''
      }
    })
    // The folder is this account's, so the server has to be another one.
    vi.spyOn(process, 'getuid').mockReturnValue(10_001)
    await folders.sync()
    vi.restoreAllMocks()
    const repair = commands.find((command) => command.includes('/find '))
    expect(repair).toMatch(new RegExp(`orca-as ${agent} -- /usr/bin/find ${path} .*-perm -g\\+r`))
  })
})
