import { mkdirSync, mkdtempSync, realpathSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { planTeamFolders } from './team-folder-plan'
import { TeamProjectFolders } from './team-project-folders'

describe('planTeamFolders', () => {
  const plan = (...folders: [string, string][]) =>
    planTeamFolders(
      folders.map(([project, path]) => ({ project, path })),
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

describe('TeamProjectFolders', () => {
  const dirs: string[] = []
  afterEach(() => {
    for (const dir of dirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('shuts a new folder before opening what is in it, then follows who has access', async () => {
    const home = realpathSync(mkdtempSync(join(tmpdir(), 'orca-team-folders-')))
    dirs.push(home)
    const root = join(home, 'orca')
    const path = join(root, 'a')
    mkdirSync(path, { recursive: true })
    mkdirSync(join(home, 'secrets'), { mode: 0o755 })
    let people = [20_001, 20_002]
    const commands: string[] = []
    const folders = new TeamProjectFolders({
      folders: async () => [{ project: 'a', path }],
      accountsFor: () => people,
      projectAccount: async () => 30_001,
      list: async (listed) => void commands.push(`list ${listed.map((one) => one.account).join()}`),
      ended: async () => {},
      roots: [root],
      shelves: [join(root, 'worktrees')],
      serverHome: home,
      run: async (file, args) => {
        const gate = args[0] === '--set' ? (args[1]?.match(/u:\d+:rwx/g) ?? []).join(' ') : ''
        commands.push(`${file.split('/').pop()} ${gate}`.trim())
        return ''
      }
    })
    await folders.sync()
    expect(folders.openFor('a')).toEqual([path])
    expect(commands.splice(0)).toEqual([
      'list 30001',
      'setfacl',
      'find',
      'setfacl u:20001:rwx u:20002:rwx u:30001:rwx'
    ])
    expect(statSync(home).mode & 0o777).toBe(0o711)
    expect(statSync(join(home, 'secrets')).mode & 0o777).toBe(0o700)
    // Ready for a first worktree.
    expect(statSync(join(root, 'worktrees')).mode & 0o777).toBe(0o711)

    await folders.sync()
    expect(commands.splice(0)).toEqual(['list 30001'])
    people = [20_002]
    await Promise.all([folders.sync(), folders.sync()])
    expect(commands).toContain('setfacl u:20002:rwx u:30001:rwx')
  })
})
