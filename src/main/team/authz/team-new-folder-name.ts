// Orca Team: the name of a new project's folder, for a member who can't see every project beside it. A name
// that another project has is taken like any other, and nothing more is said about that project.
import { lstat } from 'node:fs/promises'
import { join } from 'node:path'
import { isPathInsideOrEqual } from '../../../shared/file-access/cross-platform-path'
import type { CloneTargetCheck } from '../../../shared/git/clone/clone-target-check'
import type { KeptFolder } from '../accounts/kept-folders'
import {
  holdsEveryonesProjects,
  projectFolders,
  spellings,
  type Runtime
} from './team-project-folders'

const MAX_SUGGESTIONS = 20

export type NameTaken = (folder: string) => Promise<boolean>

/** Folders of removed projects that this person never had. */
export async function lostFolders(
  kept: readonly Pick<KeptFolder, 'path' | 'hadAccess'>[],
  userId: string
): Promise<{ path: string }[]> {
  const lost = await Promise.all(
    kept
      .filter(({ hadAccess }) => !hadAccess.includes(userId))
      .map(async ({ path }) => ((await lstat(path).catch(() => null)) ? [{ path }] : []))
  )
  return lost.flat()
}

/** Whether a folder is in, around or the same as one this person can't use. */
export async function takenByOthers(
  runtime: Runtime,
  has: (project: string) => boolean,
  lost: readonly { path: string }[]
): Promise<NameTaken> {
  const others = [
    ...lost,
    ...(await projectFolders(runtime)).filter(
      ({ project, path }) => !has(project) && !holdsEveryonesProjects(path)
    )
  ]
  return async (folder) =>
    (await spellings(folder)).some((path) =>
      others.some(
        (entry) => isPathInsideOrEqual(entry.path, path) || isPathInsideOrEqual(path, entry.path)
      )
    )
}

/** Orca's own answer about a clone's folder, or the next free name where another project has that one. */
export async function freeCloneTarget(
  check: (folderName?: string) => Promise<CloneTargetCheck>,
  destination: string,
  isTaken: NameTaken
): Promise<CloneTargetCheck> {
  const isFree = async (name: string): Promise<boolean> => !(await isTaken(join(destination, name)))
  const answer = await check()
  const { folderName } = answer
  const offered = answer.status === 'taken' ? answer.suggestedFolderName : null
  if ((await isFree(folderName)) && (offered === null || (await isFree(offered)))) {
    return answer
  }
  const taken = { status: 'taken', folderName, reason: 'not-empty' } as const
  for (let number = 2; number < MAX_SUGGESTIONS; number++) {
    const name = `${folderName}-${number}`
    if ((await isFree(name)) && (await check(name)).status === 'free') {
      return { ...taken, suggestedFolderName: name }
    }
  }
  return { ...taken, suggestedFolderName: null }
}
