// Orca Team: where a member may look for, open and make projects. The folder picker shows them the
// project folders only, without other people's projects; any other folder on the server is refused.
import { access } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { realPath } from '@orca/process-host/folder-accounts'
import { isPathInsideOrEqual } from '../../../shared/file-access/cross-platform-path'
import type { DirEntry } from '../../../shared/file-listing/directory-entry'
import { defaultProjectsDirectory } from '../../runtime/repositories/default-create-project-parent'
import type { RpcMethod } from '../../runtime/rpc/core'
import { PROJECT_ROOTS, areTeamAccountsEnabled } from '../accounts/account-launch'
import { TeamAdminError } from '../admin/team-admin-service'
import { projectFolders, type Has, type Runtime } from './team-project-folders'

/** The Docker setup's volume for projects. */
const WORKSPACES = '/workspaces'

type Places = Pick<Runtime, 'getDefaultCreateProjectParent'>
type Listing = { resolvedPath: string; entries: DirEntry[]; pathFlavor: string }

/** Where a member keeps projects, the usual place first. People's own accounts can open only the fixed ones. */
export async function memberProjectPlaces(runtime: Places): Promise<string[]> {
  const usual = runtime.getDefaultCreateProjectParent()
  const first =
    areTeamAccountsEnabled() && !isInAny(PROJECT_ROOTS, usual)
      ? defaultProjectsDirectory(homedir())
      : usual
  const hasVolume = await access(WORKSPACES).then(
    () => true,
    () => false
  )
  return [first, ...(hasVolume && first !== WORKSPACES ? [WORKSPACES] : [])]
}

const isInAny = (folders: readonly string[], path: string): boolean =>
  folders.some((folder) => isPathInsideOrEqual(realPath(folder), path))

export function spelledOut(path: string): string {
  const plain = path.trim()
  return resolve(homedir(), plain === '~' || plain.startsWith('~/') ? `.${plain.slice(1)}` : plain)
}

const refusal = (roots: readonly string[]): TeamAdminError =>
  new TeamAdminError(
    'forbidden',
    `Projects on this server are kept under ${roots.join(' or ')}. Choose a folder there.`
  )

/** Refuses to open a folder that is neither inside a place for projects nor in one of the member's own,
 *  or to make a project anywhere else. */
export async function requireProjectPlace(
  { opened, madeIn }: { opened: readonly string[]; madeIn: readonly string[] },
  runtime: Runtime,
  has: Has
): Promise<void> {
  const roots = await memberProjectPlaces(runtime)
  const real = (folder: string): string => realPath(spelledOut(folder))
  const isPlace = (folder: string): boolean => roots.some((root) => realPath(root) === folder)
  const outside = [
    ...opened.map(real).filter((folder) => !isInAny(roots, folder) || isPlace(folder)),
    ...madeIn.map(real).filter((folder) => !isInAny(roots, folder))
  ]
  if (outside.length === 0) {
    return
  }
  const own = (await projectFolders(runtime)).filter((entry) => has(entry.project))
  if (!outside.every((folder) => own.some(({ path }) => isPathInsideOrEqual(path, folder)))) {
    throw refusal(roots)
  }
}

/** The folder picker as a member uses it. */
export function withProjectFolderPicker(method: RpcMethod, has: Has): RpcMethod {
  const handler: RpcMethod['handler'] = async (params, context) => {
    const { runtime } = context
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: this method's own schema parsed them.
    const call = params as { path: string }
    const list = async (path: string): Promise<Listing> =>
      // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: this method's own answer.
      (await method.handler({ ...call, path }, context)) as Listing
    const roots = await memberProjectPlaces(runtime)
    const known = await projectFolders(runtime)
    const repos = new Set(runtime.parts.catalog.listRepos().map((repo) => repo.path))
    const mine = known.filter((entry) => has(entry.project)).map((entry) => entry.path)
    const others = known.filter((entry) => !has(entry.project)).map((entry) => entry.path)

    const isOpen = (path: string): boolean =>
      isInAny(mine, path) || (isInAny(roots, path) && !isInAny(others, path))
    const leadsToOpen = (path: string): boolean =>
      [...roots, ...mine].some((folder) => isPathInsideOrEqual(path, realPath(folder)))
    // Such a folder is named after the project.
    const holdsOnlyOthersWorktrees = (path: string): boolean => {
      const inside = known.filter((entry) => isPathInsideOrEqual(path, entry.path))
      return (
        inside.length > 0 &&
        !roots.some((root) => realPath(root) === path) &&
        inside.every((entry) => !has(entry.project) && !repos.has(entry.path))
      )
    }
    const narrowed = (listing: Listing): Listing => {
      const isAmongProjects = isOpen(realPath(listing.resolvedPath))
      return {
        ...listing,
        entries: listing.entries.filter((entry) => {
          const path = realPath(join(listing.resolvedPath, entry.name))
          return isAmongProjects
            ? isOpen(path) && !holdsOnlyOthersWorktrees(path)
            : leadsToOpen(path)
        })
      }
    }

    if (['', '~'].includes(call.path.trim())) {
      for (const start of roots) {
        const listing = isOpen(realPath(start)) && (await list(start).catch(() => null))
        if (listing) {
          return narrowed(listing)
        }
      }
      // Nobody made a project yet: creating the first one makes the folder.
      return { resolvedPath: roots[0], entries: [], pathFlavor: 'posix' }
    }
    const asked = spelledOut(call.path)
    const at = realPath(asked)
    if (!isOpen(at) && !leadsToOpen(at)) {
      throw refusal(roots)
    }
    return narrowed(await list(asked))
  }
  return { ...method, handler }
}
