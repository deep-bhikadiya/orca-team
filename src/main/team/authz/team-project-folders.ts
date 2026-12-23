// Orca Team: every folder the server's projects use.
import { realpath } from 'node:fs/promises'
import type { RpcContext } from '../../runtime/rpc/core'

export type Runtime = Pick<
  RpcContext['runtime'],
  | 'listRepos'
  | 'listFolderWorkspaces'
  | 'listProjectGroups'
  | 'listManagedWorktrees'
  | 'getDefaultCreateProjectParent'
>
export type Has = (project: string | undefined) => boolean

export async function spellings(path: string): Promise<string[]> {
  const real = await realpath(path).catch(() => path)
  return real === path ? [path] : [path, real]
}

/** Every folder a project already uses, by project. */
export async function projectFolders(
  runtime: Pick<Runtime, 'listRepos' | 'listFolderWorkspaces' | 'listManagedWorktrees'>
): Promise<{ project: string; path: string }[]> {
  const { worktrees } = await runtime.listManagedWorktrees(undefined, Number.MAX_SAFE_INTEGER)
  const known = [
    ...runtime.listRepos().map((repo) => ({ project: repo.id, path: repo.path })),
    ...runtime
      .listFolderWorkspaces()
      .map((workspace) => ({ project: `folder:${workspace.id}`, path: workspace.folderPath })),
    ...worktrees.map((worktree) => ({ project: worktree.repoId, path: worktree.path }))
  ]
  const spelled = await Promise.all(
    known.map(async ({ project, path }) =>
      (await spellings(path)).map((spelling) => ({ project, path: spelling }))
    )
  )
  return spelled.flat()
}
