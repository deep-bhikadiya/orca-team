// Orca Team: a member who creates a project gets access to it. Adding a folder an admin's choice keeps
// from them (a project itself, a folder in or around it, or one of its worktrees) is refused instead.
import { lstat } from 'node:fs/promises'
import { isPathInsideOrEqual } from '../../../shared/file-access/cross-platform-path'
import { isThreadHomeRequestOrGroup } from '../../../shared/folder-workspaces/thread-home'
import type { RpcMethod } from '../../runtime/rpc/core'
import { TeamAdminError } from '../admin/team-admin-service'
import { requireTeamRuntime } from '../admin/team-runtime'
import { projectFolders, spellings, type Has, type Runtime } from './team-project-folders'
import { projectOfWorktree } from './team-project-ids'
import { requireProjectPlace, spelledOut } from './team-project-places'

type Row = Record<string, unknown>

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
  /** The folders the call makes a new project in. */
  makesIn?: (params: Row) => string[]
  /** Adding a folder that is a project of theirs answers with that project. */
  findsOwn?: true
  /** The project whose own folder the call changes. */
  changes?: (params: Row) => string
  /** Only looks into the folder. */
  looks?: true
  /** The projects in the call's answer. */
  answers?: (result: Row) => (string | undefined)[]
}

const repoAnswer = (result: Row): (string | undefined)[] => [text(row(result.repo).id)]
const setupAnswer = (result: Row): (string | undefined)[] => repoAnswer(row(result.result))

function folderWorkspaceFolders(params: Row, runtime: Runtime): string[] {
  const group = runtime.listProjectGroups().find((entry) => entry.id === params.projectGroupId)
  return texts([text(params.folderPath) ?? group?.parentPath])
}

const destination = (params: Row): string[] => texts([params.destination])

const CREATIONS: Readonly<Record<string, Creation>> = {
  'repo.add': { opens: (params) => texts([params.path]), findsOwn: true, answers: repoAnswer },
  'repo.create': { makesIn: (params) => texts([params.parentPath]), answers: repoAnswer },
  'repo.clone': { makesIn: destination, answers: repoAnswer },
  'repo.cloneCancellable': { makesIn: destination, answers: repoAnswer },
  // Its answer names what is in the folder.
  'projectGroup.scanNested': { opens: (params) => texts([params.path]), looks: true },
  'projectGroup.importNested': {
    opens: (params) => (Array.isArray(params.projectPaths) ? texts(params.projectPaths) : []),
    findsOwn: true,
    answers: ({ projects }) =>
      Array.isArray(projects) ? projects.map((entry) => text(row(entry).projectId)) : []
  },
  'projectHostSetup.setupExistingFolder': {
    opens: (params) => texts([params.path]),
    findsOwn: true,
    answers: setupAnswer
  },
  'projectHostSetup.clone': { makesIn: destination, answers: setupAnswer },
  'projectHostSetup.update': {
    opens: (params) => texts([row(params.updates).path]),
    findsOwn: true
  },
  'folderWorkspace.create': {
    opens: folderWorkspaceFolders,
    answers: (result) => {
      const id = text(row(result.folderWorkspace).id)
      return [id && `folder:${id}`]
    }
  },
  'folderWorkspace.update': {
    opens: (params) => texts([row(params.updates).folderPath]),
    changes: (params) => `folder:${text(params.folderWorkspaceId) ?? ''}`
  },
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
const SHARED_FOLDER = 'This folder is inside another project. Ask a team admin.'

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

/** With people's own accounts on, a folder is open to one project: a second one in or around it would close
 *  both. What is left of a removed project is only for the people who had it. */
async function sharesFolder(
  { findsOwn, changes, looks }: Creation,
  { params, opened, madeIn }: { params: Row; opened: string[]; madeIn: string[] },
  runtime: Runtime,
  member: { userId: string; has: Has }
): Promise<boolean> {
  const accounts = requireTeamRuntime().serverAccounts
  if (!accounts || opened.length + madeIn.length === 0) {
    return false
  }
  const changed = changes?.(params)
  const known = (await projectFolders(runtime)).filter(({ project }) => project !== changed)
  const lost = await Promise.all(
    (await accounts.keptFolders())
      .filter(({ hadAccess }) => !hadAccess.includes(member.userId))
      .map(async ({ path }) => ((await lstat(path).catch(() => null)) ? [{ path }] : []))
  )
  const others = [...lost.flat(), ...(looks ? [] : known)]
  // A repository of theirs is found again; anything else there would be a second project.
  const isOwn = (path: string): boolean =>
    findsOwn === true &&
    known.some(
      ({ own, project, path: at }) =>
        own && at === path && !project.startsWith('folder:') && member.has(project)
    )
  const spelled = (folders: string[]): Promise<string[][]> =>
    Promise.all(folders.map((folder) => spellings(spelledOut(folder))))
  const isIn = (path: string): boolean =>
    others.some((entry) => isPathInsideOrEqual(entry.path, path))
  const isAround = (path: string): boolean =>
    others.some((entry) => isPathInsideOrEqual(path, entry.path))
  return (
    (await spelled(opened)).some(
      (paths) => !paths.some(isOwn) && paths.some((path) => isIn(path) || isAround(path))
    ) || (await spelled(madeIn)).flat().some(isIn)
  )
}

/** The projects in the answer to a call that opens or makes some. */
export const projectsAnswered = (method: string, result: unknown): string[] =>
  texts(CREATIONS[method]?.answers?.(row(result)) ?? [])

/** Whether a call opens or makes a project folder. */
export const opensFolders = (method: string): boolean => method in CREATIONS

/** The call as a member runs it: what it creates becomes theirs; any other call is unchanged. */
export function withTeamProjectCreation(method: RpcMethod, userId: string, has: Has): RpcMethod {
  const creation = CREATIONS[method.name]
  if (!creation) {
    return method
  }
  const handler: RpcMethod['handler'] = async (params, context) => {
    const { runtime } = context
    const opened = creation.opens?.(row(params), runtime) ?? []
    const madeIn = creation.makesIn?.(row(params)) ?? []
    await requireProjectPlace({ opened, madeIn }, runtime, has)
    if (await reachesOtherProject(opened, runtime, has)) {
      throw new TeamAdminError('forbidden', REFUSAL)
    }
    const call = { params: row(params), opened, madeIn }
    if (await sharesFolder(creation, call, runtime, { userId, has })) {
      throw new TeamAdminError('forbidden', SHARED_FOLDER)
    }
    const before = new Set([
      ...runtime.listRepos().map((repo) => repo.id),
      ...runtime.listFolderWorkspaces().map((workspace) => `folder:${workspace.id}`)
    ])
    const result = await method.handler(params, context)
    const answered = projectsAnswered(method.name, result).filter((id) => !has(id))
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
