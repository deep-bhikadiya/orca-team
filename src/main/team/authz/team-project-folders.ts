// Orca Team: every folder the server's projects use.
import { realpath } from 'node:fs/promises'
import type { RpcContext } from '../../runtime/rpc/core'
import type { WorkspaceLookupsPart } from '../../runtime/workspaces/catalog/workspace-lookups-part'
import { PROJECT_ROOTS, PROJECT_SHELVES } from '../accounts/account-launch'
import { botHomesMoved } from '../accounts/bot-homes-move'
import { holdsPlaces } from '../accounts/team-folder-plan'

export type Runtime = Pick<
  RpcContext['runtime'],
  'listFolderWorkspaces' | 'listProjectGroups' | 'getDefaultCreateProjectParent'
> & { parts: { catalog: Pick<WorkspaceLookupsPart, 'listRepos' | 'listManagedWorktrees'> } }
export type Has = (project: string | undefined) => boolean

/** Such as the folder all projects are in, which someone added as a project of its own. It must not stand in
 *  the way of the projects in it. */
export const holdsEveryonesProjects = (path: string): boolean =>
  holdsPlaces(path, [...PROJECT_ROOTS, ...PROJECT_SHELVES])

export async function spellings(path: string): Promise<string[]> {
  const real = await realpath(path).catch(() => path)
  return real === path ? [path] : [path, real]
}

/** Every folder a project already uses, by project. `own` is the very folder a person added; the others are
 *  worktrees and what links lead to. */
export async function projectFolders(
  runtime: Pick<Runtime, 'listFolderWorkspaces' | 'parts'>
): Promise<{ project: string; path: string; own: boolean }[]> {
  await botHomesMoved()
  const { catalog } = runtime.parts
  const { worktrees } = await catalog.listManagedWorktrees(undefined, Number.MAX_SAFE_INTEGER)
  const known = [
    ...catalog.listRepos().map((repo) => ({ project: repo.id, path: repo.path, own: true })),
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
