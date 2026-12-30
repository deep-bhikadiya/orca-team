// Orca Team: a member who creates a project gets access to it. Adding a folder an admin's choice keeps
// from them (a project itself, a folder in or around it, or one of its worktrees) is refused instead.
import { join } from 'node:path'
import { isPathInsideOrEqual } from '../../../shared/file-access/cross-platform-path'
import type { CloneTargetCheck } from '../../../shared/git/clone/clone-target-check'
import { isThreadHomeRequestOrGroup } from '../../../shared/folder-workspaces/thread-home'
import type { RpcMethod } from '../../runtime/rpc/core'
import { areTeamAccountsEnabled } from '../accounts/account-launch'
import { TeamAdminError } from '../admin/team-admin-service'
import { requireTeamRuntime } from '../admin/team-runtime'
import {
  cloneUrlFromForgePage,
  deriveValidatedClonePath
} from '../../git/repositories/cloning/repo-clone-path'
import { freeCloneTarget, lostFolders, takenByOthers } from './team-new-folder-name'
import {
  holdsEveryonesProjects,
  projectFolders,
  spellings,
  type Has,
  type Runtime
} from './team-project-folders'
import { projectOfWorktree } from './team-project-ids'
import { memberProjectPlaces, requireProjectPlace, spelledOut } from './team-project-places'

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
  /** The new project's own folder. */
  makes?: (params: Row) => string | undefined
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

function createdFolder({ parentPath, name }: Row): string | undefined {
  const [parent, folder] = [text(parentPath), text(name)?.trim()]
  return parent && folder ? join(spelledOut(parent), folder) : undefined
}

function clonedFolder(params: Row): string | undefined {
  const [url, parent] = [text(params.url), text(params.destination)]
  try {
    return url && parent
      ? deriveValidatedClonePath({
          url: cloneUrlFromForgePage(url.trim()),
          destination: spelledOut(parent),
          folderName: text(params.folderName)
        })
      : undefined
  } catch {
    // The clone itself says what is wrong with it.
    return undefined
  }
}

const CHECK_CLONE = 'repo.checkCloneTarget'

const AGENT_LAUNCH: Creation = {
  opens: (params, runtime) => {
    const target = row(params.target)
    return target.kind === 'create-folder-workspace'
      ? folderWorkspaceFolders(row(target.create), runtime)
      : []
  },
  answers: (result) => [projectOfWorktree(text(result.worktreeId))]
}

const CREATIONS: Readonly<Record<string, Creation>> = {
  'repo.add': { opens: (params) => texts([params.path]), findsOwn: true, answers: repoAnswer },
  'repo.create': {
    makesIn: (params) => texts([params.parentPath]),
    makes: createdFolder,
    answers: repoAnswer
  },
  'repo.clone': { makesIn: destination, makes: clonedFolder, answers: repoAnswer },
  'repo.cloneCancellable': { makesIn: destination, makes: clonedFolder, answers: repoAnswer },
  [CHECK_CLONE]: { makesIn: destination },
  // Its answer names the repository the folder is in.
  'repo.enclosingGitRepo': {
    opens: (params) => texts([params.parentPath]).map(spelledOut),
    looks: true
  },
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
  'projectHostSetup.clone': { makesIn: destination, makes: clonedFolder, answers: setupAnswer },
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
  'agent.launch': AGENT_LAUNCH,
  // The same launch, sent again when its answer was lost.
  'agent.launchReplay': AGENT_LAUNCH
}

const REFUSAL =
  'That folder belongs to a project you do not have access to. Ask a team admin to add you.'
const sharedFolder = (places: readonly string[]): string =>
  `This folder is in or around another project. Choose a different one in ${places.join(' or ')}.`
const NEEDS_PROJECT = "A chat without a project can't run on this server. Choose a project for it."
const NAME_TAKEN = 'A folder with that name is already there. Choose another name or parent folder.'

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
  const known = (await projectFolders(runtime)).filter(
    ({ project, path }) => project !== changed && !holdsEveryonesProjects(path)
  )
  const lost = await lostFolders(await accounts.keptFolders(), member.userId)
  const others = [...lost, ...(looks ? [] : known)]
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
    // Its folder is outside the folders that separate accounts can use, so no agent could start in it.
    if (
      isThreadHomeRequestOrGroup(text(row(params).projectGroupId) ?? '') &&
      areTeamAccountsEnabled()
    ) {
      throw new TeamAdminError('forbidden', NEEDS_PROJECT)
    }
    const opened = creation.opens?.(row(params), runtime) ?? []
    const madeIn = creation.makesIn?.(row(params)) ?? []
    await requireProjectPlace({ opened, madeIn }, runtime, has)
    if (await reachesOtherProject(opened, runtime, has)) {
      throw new TeamAdminError('forbidden', REFUSAL)
    }
    const call = { params: row(params), opened, madeIn }
    if (await sharesFolder(creation, call, runtime, { userId, has })) {
      throw new TeamAdminError('forbidden', sharedFolder(await memberProjectPlaces(runtime)))
    }
    const makes = creation.makes?.(row(params))
    if (makes !== undefined || method.name === CHECK_CLONE) {
      const kept = (await requireTeamRuntime().serverAccounts?.keptFolders()) ?? []
      const isTaken = await takenByOthers(runtime, has, await lostFolders(kept, userId))
      if (makes === undefined) {
        const check = async (folderName?: string): Promise<CloneTargetCheck> => {
          const asked = folderName === undefined ? params : { ...row(params), folderName }
          // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: this method's own answer.
          return ((await method.handler(asked, context)) as { target: CloneTargetCheck }).target
        }
        return { target: await freeCloneTarget(check, spelledOut(madeIn[0] ?? ''), isTaken) }
      }
      if (await isTaken(makes)) {
        throw new TeamAdminError('forbidden', NAME_TAKEN)
      }
    }
    const before = new Set([
      ...runtime.parts.catalog.listRepos().map((repo) => repo.id),
      ...runtime.listFolderWorkspaces().map((workspace) => `folder:${workspace.id}`)
    ])
    const result = await method.handler(params, context)
    const own = projectsAnswered(method.name, result).filter((id) => !has(id))
    if (own.some((id) => before.has(id))) {
      throw new TeamAdminError('forbidden', REFUSAL)
    }
    if (own.length > 0) {
      const team = requireTeamRuntime()
      await team.access.grantCreatedProjects(userId, own)
      await team.serverAccounts?.sync()
    }
    return result
  }
  return { ...method, handler }
}
