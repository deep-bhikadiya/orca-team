// Orca Team: who may list the folders around projects. Everyone passes through those, but their names
// show whose projects are on the server, so only people who may open everything in one can list it.
import type { Stats } from 'node:fs'
import { lstat, readdir } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { SETFACL, type AccountCommand } from './account-commands'
import { CLOSED_SHELVES } from './account-launch'
import { folderIdentity } from './folder-gate'
import type { TeamFolderPlan } from './team-folder-plan'

export type FolderListers = {
  /** The accounts of the owner and admins, who can open every project. */
  all: readonly number[]
  /** Every person's account, to take a list away from. */
  people: readonly number[]
}

/** The folders around projects, each with the accounts that may list it. A folder deeper than the first
 *  level of a root or shelf has none: whoever can rename things above it could put another in its place. */
export async function planFolderLists(
  { gates }: Pick<TeamFolderPlan, 'gates'>,
  shelves: readonly string[],
  all: readonly number[],
  accountsFor: (project: string) => readonly number[]
): Promise<Map<string, readonly number[]>> {
  const projects = new Map(gates.map(({ path, project }) => [path, project]))
  const folders = new Set(shelves)
  for (const { passThrough } of gates) {
    const [root, parent] = passThrough
    folders.add(root)
    if (parent && (dirname(parent) === root || shelves.includes(dirname(parent)))) {
      folders.add(parent)
    }
  }
  const lists = new Map<string, readonly number[]>()
  for (const folder of folders) {
    if (CLOSED_SHELVES.includes(folder)) {
      continue
    }
    const only = shelves.includes(dirname(folder)) ? await onlyProject(folder, projects) : undefined
    lists.set(folder, only === undefined ? all : [...new Set([...all, ...accountsFor(only)])])
  }
  return lists
}

/** The project that everything in a folder belongs to, such as where Orca keeps its worktrees. */
async function onlyProject(
  folder: string,
  projects: ReadonlyMap<string, string>
): Promise<string | undefined> {
  const names = await readdir(folder).catch(() => [])
  const found = new Set(names.map((name) => projects.get(join(folder, name))))
  return found.size === 1 ? [...found][0] : undefined
}

export class FolderLists {
  private readonly applied = new Map<string, string>()

  constructor(private readonly run: AccountCommand) {}

  /** `gates` are the projects' own folders, whose access is not decided here. */
  async apply(
    lists: ReadonlyMap<string, readonly number[]>,
    people: readonly number[],
    gates: ReadonlySet<string>
  ): Promise<void> {
    for (const path of this.applied.keys()) {
      if (!lists.has(path)) {
        if (!gates.has(path) && people.length > 0 && (await ownFolder(path))) {
          await this.run(SETFACL, ['-x', entriesOf(people), '--', path])
        }
        this.applied.delete(path)
      }
    }
    for (const [path, listers] of lists) {
      await this.set(path, listers, people)
    }
  }

  private async set(
    path: string,
    listers: readonly number[],
    people: readonly number[]
  ): Promise<void> {
    const found = await ownFolder(path)
    if (!found) {
      return
    }
    const others = people.filter((account) => !listers.includes(account))
    const wanted = `${folderIdentity(found)} ${listers.join(',')} ${others.join(',')}`
    if (this.applied.get(path) === wanted) {
      return
    }
    const allowed = listers.map((account) => `u:${account}:r-x,`).join('')
    const removed = others.length > 0 ? ['-x', entriesOf(others)] : []
    await this.run(SETFACL, [...removed, '-m', `${allowed}g::---,m::rwx,o::--x`, '--', path])
    this.applied.set(path, wanted)
  }
}

export const entriesOf = (accounts: readonly number[]): string =>
  accounts.map((account) => `u:${account}`).join()

/** Only the server's own folders: a person could point any other one elsewhere. */
async function ownFolder(path: string): Promise<Stats | null> {
  const found = await lstat(path).catch(() => null)
  return found?.isDirectory() && found.uid === process.getuid?.() ? found : null
}
