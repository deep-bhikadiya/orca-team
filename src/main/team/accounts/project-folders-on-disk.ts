// Orca Team: what is really on disk where projects have or had a folder.
import type { Stats } from 'node:fs'
import { lstat, realpath } from 'node:fs/promises'
import { dirname } from 'node:path'
import { isPathInsideOrEqual } from '../../../shared/file-access/cross-platform-path'
import { isENOENT } from '../../filesystem/local-file-io/filesystem-path-containment'
import type { KeptFolder } from './kept-folders'
import type { TeamProjectFolder } from './team-folder-plan'

/** A project's folder as it is on disk. `owner` is the account that made it. */
export type FoundFolder = TeamProjectFolder & { owner: number }

/** The account of each listed project; undefined where it could not be had. */
type ProjectAccounts = ReadonlyMap<string, number | undefined>

export async function foundFolders(
  added: readonly TeamProjectFolder[],
  accounts: ProjectAccounts
): Promise<FoundFolder[]> {
  const found = await Promise.all(
    added.map(async (folder): Promise<FoundFolder[]> => {
      const path = await realpath(folder.path).catch(() => null)
      const owner = path && (await lstat(path).catch(() => null))?.uid
      if (path === null || typeof owner !== 'number') {
        return []
      }
      const account = accounts.get(folder.project)
      const own = owner === account || (folder.own && path === folder.path)
      return [{ project: folder.project, path, own, account, owner }]
    })
  )
  return found.flat()
}

/** The folders a project had before and no longer names, such as the one it was moved from. They still
 *  follow who has the project. Not shut: a worktree also drops off the list when Git can't be asked, and
 *  shutting it would stop its people's programs. */
export async function leftFolders(
  kept: readonly KeptFolder[],
  found: readonly FoundFolder[],
  accounts: ProjectAccounts,
  roots: readonly string[]
): Promise<FoundFolder[]> {
  const projects = new Map([...accounts].map(([project, account]) => [account, project]))
  const left = await Promise.all(
    kept.map(async ({ path, account }): Promise<FoundFolder[]> => {
      const project = projects.get(account)
      if (
        project === undefined ||
        !roots.some((root) => isPathInsideOrEqual(root, path)) ||
        found.some((folder) => folder.path === path && folder.project === project)
      ) {
        return []
      }
      const folder = await realFolder(path)
      return folder ? [{ project, path, own: false, account, owner: folder.uid }] : []
    })
  )
  return left.flat()
}

/** Without the folders of removed projects that the server deleted: a new project in the same place would
 *  get the old account. One that its own account could have moved away stays, or it could be moved back
 *  with nothing known about it. */
export async function withoutDeleted(
  kept: readonly KeptFolder[],
  accounts: ProjectAccounts,
  roots: readonly string[],
  shelves: readonly string[],
  server: number | undefined
): Promise<KeptFolder[]> {
  const listed = new Set(accounts.values())
  if (listed.has(undefined)) {
    return [...kept]
  }
  const isDeleted = async ({ path, account, ownedByServer }: KeptFolder): Promise<boolean> => {
    const parent = dirname(path)
    // Projects' accounts can't write in a root. On a shelf they can, but each moves only what it owns.
    if (
      listed.has(account) ||
      !(roots.includes(parent) || (ownedByServer && shelves.includes(parent)))
    ) {
      return false
    }
    const isGone = await lstat(path).then(() => false, isENOENT)
    return isGone && (await realFolder(parent))?.uid === server
  }
  const deleted = await Promise.all(kept.map(isDeleted))
  return kept.filter((_, at) => !deleted[at])
}

/** A folder that is still where it was: a link in its place would lead to someone else's. */
export async function realFolder(path: string): Promise<Stats | null> {
  const found = await lstat(path).catch(() => null)
  return found?.isDirectory() && (await realpath(path).catch(() => null)) === path ? found : null
}
