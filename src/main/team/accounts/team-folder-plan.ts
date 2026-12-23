// Orca Team: which project folders open for whom, worked out before anything on disk changes.
import { dirname } from 'node:path'
import { isPathInsideOrEqual } from '../../../shared/file-access/cross-platform-path'

export type TeamProjectFolder = { project: string; path: string }

export type TeamFolderGate = {
  path: string
  project: string
  /** Folders above it that people pass through without being able to list them. */
  passThrough: string[]
}

export type TeamFolderPlan = {
  gates: TeamFolderGate[]
  /** Kept closed for everyone: outside the project roots, or mixed up with another project. */
  closed: TeamProjectFolder[]
}

const inside = (outer: string, path: string): boolean =>
  outer !== path && isPathInsideOrEqual(outer, path)

/** `folders`, `roots` and `shelves` are real paths. One gate per outermost folder: whatever is in it
 *  follows it. A folder around a root or a shelf never opens, so adding it as a project closes nothing. */
export function planTeamFolders(
  added: readonly TeamProjectFolder[],
  roots: readonly string[],
  shelves: readonly string[]
): TeamFolderPlan {
  const holdsProjects = ({ path }: TeamProjectFolder): boolean =>
    [...roots, ...shelves].some((place) => isPathInsideOrEqual(path, place))
  const plan: TeamFolderPlan = { gates: [], closed: added.filter(holdsProjects) }
  const folders = added.filter((folder) => !holdsProjects(folder))
  const planned = new Set<string>()
  for (const folder of folders) {
    const { project, path } = folder
    const root = roots.find((entry) => inside(entry, path))
    const mixed = folders.some(
      (other) =>
        other.project !== project &&
        (isPathInsideOrEqual(other.path, path) || isPathInsideOrEqual(path, other.path))
    )
    if (!root || mixed) {
      plan.closed.push(folder)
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
