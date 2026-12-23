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

/** Every folder a project already uses, by project. `own` is the very folder a person added; the others are
 *  worktrees and what links lead to. */
export async function projectFolders(
  runtime: Pick<Runtime, 'listRepos' | 'listFolderWorkspaces' | 'listManagedWorktrees'>
): Promise<{ project: string; path: string; own: boolean }[]> {
  const { worktrees } = await runtime.listManagedWorktrees(undefined, Number.MAX_SAFE_INTEGER)
  const known = [
    ...runtime.listRepos().map((repo) => ({ project: repo.id, path: repo.path, own: true })),
    ...runtime.listFolderWorkspaces().map((workspace) => ({
      project: `folder:${workspace.id}`,
      path: workspace.folderPath,
      own: true
    })),
    ...worktrees.map((worktree) => ({ project: worktree.repoId, path: worktree.path, own: false }))
  ]
  const spelled = await Promise.all(
    known.map(async ({ project, path, own }) =>
      (await spellings(path)).map((spelling) => ({
        project,
        path: spelling,
        own: own && spelling === path
      }))
    )
  )
  return spelled.flat()
}
