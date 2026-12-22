// Orca Team: a member who creates a project gets access to it. Adding a folder an admin's choice keeps
// from them (a project itself, a folder in or around it, or one of its worktrees) is refused instead.
import { realpath } from 'node:fs/promises'
import { isPathInsideOrEqual } from '../../../shared/file-access/cross-platform-path'
import { isThreadHomeRequestOrGroup } from '../../../shared/folder-workspaces/thread-home'
import type { RpcContext, RpcMethod } from '../../runtime/rpc/core'
import { TeamAdminError } from '../admin/team-admin-service'
import { requireTeamRuntime } from '../admin/team-runtime'
import { projectOfWorktree } from './team-project-ids'

type Row = Record<string, unknown>
type Runtime = Pick<
  RpcContext['runtime'],
  'listRepos' | 'listFolderWorkspaces' | 'listProjectGroups' | 'listManagedWorktrees'
>
type Has = (project: string | undefined) => boolean

const row = (value: unknown): Row =>
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: any object reads as a row of unknown fields.
  typeof value === 'object' && value !== null ? (value as Row) : {}
const text = (value: unknown): string | undefined =>
  typeof value === 'string' && value !== '' ? value : undefined
const texts = (values: readonly unknown[]): string[] =>
  values.map(text).filter((value): value is string => value !== undefined)

type Creation = {
  /** Existing folders the call opens as a project. A new, empty folder exposes nothing. */
  opens?: (params: Row, runtime: Runtime) => string[]
  /** The projects in the call's answer. */
  answers?: (result: Row) => (string | undefined)[]
}

const repoAnswer = (result: Row): (string | undefined)[] => [text(row(result.repo).id)]
const setupAnswer = (result: Row): (string | undefined)[] => repoAnswer(row(result.result))

function folderWorkspaceFolders(params: Row, runtime: Runtime): string[] {
  const group = runtime.listProjectGroups().find((entry) => entry.id === params.projectGroupId)
  return texts([text(params.folderPath) ?? group?.parentPath])
}

const CREATIONS: Readonly<Record<string, Creation>> = {
  'repo.add': { opens: (params) => texts([params.path]), answers: repoAnswer },
  'repo.create': { answers: repoAnswer },
  'repo.clone': { answers: repoAnswer },
  'repo.cloneCancellable': { answers: repoAnswer },
  'projectGroup.importNested': {
    opens: (params) => (Array.isArray(params.projectPaths) ? texts(params.projectPaths) : []),
    answers: ({ projects }) =>
      Array.isArray(projects) ? projects.map((entry) => text(row(entry).projectId)) : []
  },
  'projectHostSetup.setupExistingFolder': {
    opens: (params) => texts([params.path]),
    answers: setupAnswer
  },
  'projectHostSetup.clone': { answers: setupAnswer },
  'projectHostSetup.update': { opens: (params) => texts([row(params.updates).path]) },
  'folderWorkspace.create': {
    opens: folderWorkspaceFolders,
    answers: (result) => {
      const id = text(row(result.folderWorkspace).id)
      return [id && `folder:${id}`]
    }
  },
  'folderWorkspace.update': { opens: (params) => texts([row(params.updates).folderPath]) },
  'agent.launch': {
    opens: (params, runtime) => {
      const target = row(params.target)
      return target.kind === 'create-folder-workspace'
        ? folderWorkspaceFolders(row(target.create), runtime)
        : []
    },
    answers: (result) => [projectOfWorktree(text(result.worktreeId))]
  }
}

const REFUSAL =
  'That folder belongs to a project you do not have access to. Ask a team admin to add you.'

async function spellings(path: string): Promise<string[]> {
  const real = await realpath(path).catch(() => path)
  return real === path ? [path] : [path, real]
}

/** Every folder a project already uses, by project. */
export async function projectFolders(
  runtime: Runtime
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

/** True when a folder is in, around or the same as another project's, and in none of the member's. */
async function reachesOtherProject(folders: string[], runtime: Runtime, has: Has) {
  if (folders.length === 0) {
    return false
  }
  const known = await projectFolders(runtime)
  const opened = (await Promise.all(folders.map(spellings))).flat()
  return opened.some(
    (path) =>
      !known.some((entry) => has(entry.project) && isPathInsideOrEqual(entry.path, path)) &&
      known.some(
        (entry) =>
          !has(entry.project) &&
          (isPathInsideOrEqual(entry.path, path) || isPathInsideOrEqual(path, entry.path))
      )
  )
}

/** Whether a call opens or makes a project folder. */
export const opensFolders = (method: string): boolean => method in CREATIONS

export async function isInOtherProject(path: string, runtime: Runtime, has: Has): Promise<boolean> {
  const around = (await projectFolders(runtime)).filter((entry) =>
    isPathInsideOrEqual(entry.path, path)
  )
  return around.length > 0 && !around.some((entry) => has(entry.project))
}

/** The call as a member runs it: what it creates becomes theirs; any other call is unchanged. */
export function withTeamProjectCreation(method: RpcMethod, userId: string, has: Has): RpcMethod {
  const creation = CREATIONS[method.name]
  if (!creation) {
    return method
  }
  const handler: RpcMethod['handler'] = async (params, context) => {
    const { runtime } = context
    if (await reachesOtherProject(creation.opens?.(row(params), runtime) ?? [], runtime, has)) {
      throw new TeamAdminError('forbidden', REFUSAL)
    }
    const before = new Set([
      ...runtime.listRepos().map((repo) => repo.id),
      ...runtime.listFolderWorkspaces().map((workspace) => `folder:${workspace.id}`)
    ])
    const result = await method.handler(params, context)
    const answered = texts(creation.answers?.(row(result)) ?? []).filter((id) => !has(id))
    if (answered.some((id) => before.has(id))) {
      throw new TeamAdminError('forbidden', REFUSAL)
    }
    // The shared home for chats that belong to no project stays everyone's and no one's.
    const own = answered.filter((id) => !isThreadHome(id, runtime))
    if (own.length > 0) {
      const team = requireTeamRuntime()
      await team.access.grantCreatedProjects(userId, own)
      await team.serverAccounts?.sync()
    }
    return result
  }
  return { ...method, handler }
}

function isThreadHome(project: string, runtime: Runtime): boolean {
  const workspace = runtime.listFolderWorkspaces().find((entry) => `folder:${entry.id}` === project)
  return workspace !== undefined && isThreadHomeRequestOrGroup(workspace.projectGroupId)
}
