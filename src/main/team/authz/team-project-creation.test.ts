import { mkdir, mkdtemp, realpath, rm, symlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { RpcContext, RpcMethod } from '../../runtime/rpc/core'
import { setTeamRuntime, type TeamRuntime } from '../admin/team-runtime'
import { withTeamProjectCreation } from './team-project-creation'

describe('projects a member creates', () => {
  let root: string
  let repos: { id: string; path: string }[]
  let mine: Set<string>
  let granted: string[]
  let usual: string
  let kept: { path: string; hadAccess: string[] }[] | undefined

  beforeEach(async () => {
    root = await realpath(await mkdtemp(join(tmpdir(), 'team-create-')))
    for (const folder of ['mine/sub', 'secret/sub', 'secret-worktree', 'free']) {
      await mkdir(join(root, folder), { recursive: true })
    }
    await symlink(join(root, 'secret'), join(root, 'alias'))
    repos = [
      { id: 'mine', path: join(root, 'mine') },
      { id: 'secret', path: join(root, 'secret') }
    ]
    mine = new Set(['mine'])
    granted = []
    usual = root
    kept = undefined
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only the grant is reached.
    setTeamRuntime({
      access: {
        grantCreatedProjects: async (_user: string, ids: readonly string[]) => {
          granted.push(...ids)
        }
      },
      get serverAccounts() {
        return kept && { keptFolders: async () => kept, sync: async () => {} }
      }
    } as unknown as TeamRuntime)
  })
  afterEach(async () => {
    setTeamRuntime(null)
    await rm(root, { recursive: true, force: true })
  })

  /** Runs a call the way Orca would: a path already registered answers with that project. */
  function call(
    name: string,
    params: {
      path: string
      parentPath?: string
      folderPath?: string
      name?: string
      url?: string
      destination?: string
      folderName?: string
    }
  ): Promise<unknown> {
    const method = {
      name,
      handler: async ({ path, folderName = 'secret' }: { path: string; folderName?: string }) => {
        if (name === 'repo.checkCloneTarget') {
          return { target: { status: 'free', folderName } }
        }
        const known = repos.find((repo) => repo.path === path)
        const repo = known ?? { id: `new:${basename(path)}`, path }
        if (!known) {
          repos.push(repo)
        }
        return { repo }
      }
    }
    const runtime = {
      listRepos: () => repos,
      listFolderWorkspaces: () => [],
      listProjectGroups: () => [],
      getDefaultCreateProjectParent: () => usual,
      listManagedWorktrees: async () => ({
        worktrees: [{ repoId: 'secret', path: join(root, 'secret-worktree') }]
      })
    }
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: a minimal unary method and the runtime reads it is given.
    const wrapped = withTeamProjectCreation(method as unknown as RpcMethod, 'user', (project) =>
      mine.has(project ?? '')
    )
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: see above.
    return Promise.resolve(wrapped.handler(params as never, { runtime } as unknown as RpcContext))
  }

  it('gives them the new project', async () => {
    await call('repo.add', { path: join(root, 'free') })
    await call('repo.create', { path: join(root, 'fresh') })
    expect(granted).toEqual(['new:free', 'new:fresh'])
  })

  it.each(['secret', 'secret/sub', 'secret-worktree', 'alias', 'alias/sub'])(
    "refuses to add %s, which reaches a project they don't have",
    async (folder) => {
      await expect(call('repo.add', { path: join(root, folder) })).rejects.toThrow(
        /do not have access/
      )
      expect(repos).toHaveLength(2)
      expect(granted).toEqual([])
    }
  )

  it('lets them add a folder inside their own project', async () => {
    await call('repo.add', { path: join(root, 'mine/sub') })
    expect(granted).toEqual(['new:sub'])
  })

  it('refuses a folder where projects are not kept', async () => {
    await expect(call('repo.add', { path: tmpdir() })).rejects.toThrow('Choose a folder there')
    await expect(call('repo.add', { path: root })).rejects.toThrow('Choose a folder there')
  })

  it('never hands over a project that was already there', async () => {
    await expect(call('repo.create', { path: join(root, 'secret') })).rejects.toThrow(
      /do not have access/
    )
    await call('repo.add', { path: join(root, 'mine') })
    expect(granted).toEqual([])
  })

  it("with people's own accounts, keeps a second project out of any project's folder", async () => {
    kept = []
    await mkdir(join(root, 'group/theirs'), { recursive: true })
    repos.push({ id: 'theirs', path: join(root, 'group/theirs') })
    mine.add('theirs')
    for (const [name, params] of [
      ['repo.add', { path: join(root, 'mine/sub') }],
      ['repo.add', { path: join(root, 'group') }],
      ['folderWorkspace.create', { path: '', folderPath: join(root, 'mine') }],
      ['repo.create', { path: '', parentPath: join(root, 'mine/sub') }],
      ['repo.create', { path: '', parentPath: ` ${join(root, 'mine')}` }]
    ] as const) {
      await expect(call(name, params)).rejects.toThrow('in or around another project')
    }
    expect(repos).toHaveLength(3)
    await call('repo.add', { path: join(root, 'mine') })
    await call('repo.create', { path: join(root, 'fresh'), parentPath: root })
    expect(granted).toEqual(['new:fresh'])
  })

  it("still makes projects in the place for them when that is someone's project too", async () => {
    kept = []
    for (const [id, path] of [
      ['places', '/home/orca/orca/projects'],
      ['home', '/home/orca'],
      ['theirs', '/home/orca/orca/projects/theirs']
    ] as const) {
      repos.push({ id, path })
    }
    usual = '/home/orca/orca/projects'
    await call('repo.create', { path: `${usual}/new`, parentPath: usual, name: 'new' })
    expect(granted).toEqual(['new:new'])
    await expect(
      call('repo.create', { path: '', parentPath: `${usual}/theirs`, name: 'new' })
    ).rejects.toThrow('in or around another project')
  })

  it("treats the name of a project they can't see as taken, and offers another", async () => {
    const url = 'https://git.example.com/team/secret.git'
    const clone = { path: '', url, destination: root }
    for (const [name, params] of [
      ['repo.clone', clone],
      ['repo.create', { path: '', parentPath: root, name: 'secret' }]
    ] as const) {
      await expect(call(name, params)).rejects.toThrow('A folder with that name is already there')
    }
    expect(granted).toEqual([])
    expect(await call('repo.checkCloneTarget', clone)).toEqual({
      target: {
        status: 'taken',
        folderName: 'secret',
        reason: 'not-empty',
        suggestedFolderName: 'secret-2'
      }
    })
    await call('repo.clone', { ...clone, path: join(root, 'secret-2'), folderName: 'secret-2' })
    expect(granted).toEqual(['new:secret-2'])
  })

  it("gives a removed project's folder only to people who had it", async () => {
    kept = [
      { path: join(root, 'free'), hadAccess: ['someone'] },
      { path: join(root, 'secret-worktree'), hadAccess: [] }
    ]
    await expect(call('repo.add', { path: join(root, 'free') })).rejects.toThrow(
      'in or around another project'
    )
    kept[0]!.hadAccess.push('user')
    await call('repo.add', { path: join(root, 'free') })
    expect(granted).toEqual(['new:free'])
  })
})
