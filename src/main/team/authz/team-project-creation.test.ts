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
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only the grant is reached.
    setTeamRuntime({
      access: {
        grantCreatedProjects: async (_user: string, ids: readonly string[]) => {
          granted.push(...ids)
        }
      }
    } as unknown as TeamRuntime)
  })
  afterEach(async () => {
    setTeamRuntime(null)
    await rm(root, { recursive: true, force: true })
  })

  /** Runs a call the way Orca would: a path already registered answers with that project. */
  function call(name: string, params: { path: string }): Promise<unknown> {
    const method = {
      name,
      handler: async ({ path }: { path: string }) => {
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
      getDefaultCreateProjectParent: () => root,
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
})
