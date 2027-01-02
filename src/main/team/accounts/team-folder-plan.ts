// Orca Team: which project folders open for whom, worked out before anything on disk changes.
import { dirname } from 'node:path'
import { isPathInsideOrEqual } from '../../../shared/file-access/cross-platform-path'
import { isMisplaced } from './own-chats'

export type TeamProjectFolder = {
  project: string
  path: string
  /** Beyond doubt the project's: a person added this very folder, or its account made it. That Git calls a
   *  folder a worktree is not enough, because an agent can make it say so of any folder. */
  own: boolean
  account?: number
}

export type TeamFolderGate = {
  path: string
  project: string
  /** Folders above it that people pass through without being able to list them. */
  passThrough: string[]
}

export type ClosedFolder<F = TeamProjectFolder> = F & {
  /** Around everyone's projects, outside the places for them, mixed up with another project, or a stray
   *  worktree: one that lies in or around another project's folder, or where only the server makes folders. */
  reason: 'around' | 'outside' | 'mixed' | 'stray'
}

export type TeamFolderPlan<F = TeamProjectFolder> = {
  gates: TeamFolderGate[]
  /** Kept closed for everyone. A stray worktree leaves the project it reaches as it is. */
  closed: ClosedFolder<F>[]
}

const inside = (outer: string, path: string): boolean =>
  outer !== path && isPathInsideOrEqual(outer, path)

const overlap = (one: string, other: string): boolean =>
  isPathInsideOrEqual(one, other) || isPathInsideOrEqual(other, one)

/** A folder that a place for everyone's projects is in. Added as a project it opens to nobody. */
export const holdsPlaces = (path: string, places: readonly string[]): boolean =>
  places.some((place) => isPathInsideOrEqual(path, place))

/** `folders`, `roots` and `shelves` are real paths. One gate per outermost folder: whatever is in it
 *  follows it. A folder around a root or a shelf never opens, so adding it as a project closes nothing.
 *  `kept` are the folders that had an account before; a stray worktree doesn't get those either. */
export function planTeamFolders<F extends TeamProjectFolder>(
  added: readonly F[],
  roots: readonly string[],
  shelves: readonly string[],
  kept: readonly { path: string; account: number }[] = []
): TeamFolderPlan<F> {
  const places = [...roots, ...shelves]
  const holdsProjects = ({ path }: TeamProjectFolder): boolean => holdsPlaces(path, places)
  const own = added.filter(
    (folder) => folder.own && !holdsProjects(folder) && !isMisplaced(folder.project, folder.path)
  )
  const isStray = ({ project, path, account }: TeamProjectFolder): boolean =>
    isMisplaced(project, path) ||
    (!own.some((folder) => folder.project === project && isPathInsideOrEqual(folder.path, path)) &&
      (own.some((folder) => folder.project !== project && overlap(folder.path, path)) ||
        kept.some(
          (folder) =>
            account !== undefined && folder.account !== account && overlap(folder.path, path)
        )))
  const plan: TeamFolderPlan<F> = { gates: [], closed: [] }
  const folders: F[] = []
  for (const folder of added) {
    if (holdsProjects(folder)) {
      plan.closed.push({ ...folder, reason: 'around' })
    } else if (isStray(folder)) {
      plan.closed.push({ ...folder, reason: 'stray' })
    } else {
      folders.push(folder)
    }
  }
  const planned = new Set<string>()
  for (const folder of folders) {
    const { project, path } = folder
    const root = roots.find((entry) => inside(entry, path))
    if (!root) {
      plan.closed.push({ ...folder, reason: 'outside' })
      continue
    }
    if (folders.some((other) => other.project !== project && overlap(other.path, path))) {
      plan.closed.push({ ...folder, reason: 'mixed' })
      continue
    }
    if (planned.has(path) || folders.some((other) => inside(other.path, path))) {
      continue
    }
    planned.add(path)
    const passThrough = [root]
    for (let above = dirname(path); above !== root; above = dirname(above)) {
      passThrough.push(above)
    }
    plan.gates.push({ path, project, passThrough })
  }
  return plan
}
