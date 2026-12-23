// Orca Team: which account each folder gets and which folders are shut, worked out before anything changes.
import { isPathInsideOrEqual } from '../../../shared/file-access/cross-platform-path'
import { mergeKept, type KeptFolder } from './kept-folders'
import {
  planTeamFolders,
  type ClosedFolder,
  type TeamFolderGate,
  type TeamFolderPlan
} from './team-folder-plan'
import type { FoundFolder } from './project-folders-on-disk'

export type FolderToClose = {
  path: string
  reason: ClosedFolder['reason'] | 'removed'
  /** What is on disk may still let people in. */
  wasOpen: boolean
}

export type FolderAssignment = {
  plan: TeamFolderPlan<FoundFolder>
  gates: { gate: TeamFolderGate; account: number }[]
  toClose: FolderToClose[]
  /** Every folder with an account, the deepest first. */
  listed: KeptFolder[]
  /** Those to remember once Orca no longer lists them. */
  kept: KeptFolder[]
}

export function assignFolders({
  folders,
  accounts,
  kept: keptBefore,
  roots,
  shelves,
  server,
  peopleFor
}: {
  folders: readonly FoundFolder[]
  /** The account of each listed project; undefined where it could not be had. */
  accounts: ReadonlyMap<string, number | undefined>
  kept: readonly KeptFolder[]
  roots: readonly string[]
  shelves: readonly string[]
  server: number | undefined
  peopleFor: (project: string) => string[]
}): FolderAssignment {
  const projects = new Map([...accounts].map(([project, account]) => [account, project]))
  const owners = new Map(folders.map(({ path, owner }) => [path, owner]))
  const before = new Map(keptBefore.map((folder) => [folder.path, folder]))
  const entry = (path: string, account: number, project: string): KeptFolder => ({
    path,
    account,
    project,
    hadAccess: peopleFor(project),
    ownedByServer: owners.has(path)
      ? owners.get(path) === server
      : before.get(path)?.ownedByServer === true
  })
  const kept = keptBefore.map((folder) => {
    const project = projects.get(folder.account)
    return project === undefined ? folder : entry(folder.path, folder.account, project)
  })
  const plan = planTeamFolders(folders, roots, shelves, kept)
  const gates = plan.gates.flatMap((gate) => {
    const account = accounts.get(gate.project)
    return account === undefined ? [] : [{ gate, account }]
  })

  const isPlace = (path: string): boolean => roots.some((root) => isPathInsideOrEqual(root, path))
  const toClose: FolderToClose[] = []
  const outside: KeptFolder[] = []
  const mixed: KeptFolder[] = []
  for (const { path, project, account, owner, reason } of plan.closed) {
    const wasOpen =
      isPlace(path) && kept.some((folder) => folder.path === path && folder.account === account)
    toClose.push({ path, reason, wasOpen })
    const isOthers = kept.some(
      (folder) => folder.account !== account && isPathInsideOrEqual(folder.path, path)
    )
    if (account === undefined || isOthers) {
      continue
    }
    if (reason === 'mixed') {
      mixed.push(entry(path, account, project))
    } else if (reason === 'outside' && owner !== 0 && owner !== server) {
      // Such as a worktree in /tmp: its files are people's. The server's own folders stay its own.
      outside.push(entry(path, account, project))
    }
  }
  const opening = gates.map(({ gate, account }) => entry(gate.path, account, gate.project))
  const merged = mergeKept(kept, opening, outside)
  // Without every project's account, one that is still there could look removed.
  if (!projects.has(undefined)) {
    for (const { path, account } of merged) {
      if (!projects.has(account) && isPlace(path)) {
        toClose.push({ path, reason: 'removed', wasOpen: true })
      }
    }
  }
  return { plan, gates, toClose, listed: mergeKept(merged, [], mixed), kept: merged }
}
