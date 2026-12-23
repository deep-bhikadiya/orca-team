// Orca Team: who may list the folders around projects. Everyone passes through those, but their names
// show whose projects are on the server, so only people who may open everything in one can list it.
import { lstat } from 'node:fs/promises'
import { dirname } from 'node:path'
import { SETFACL, type AccountCommand } from './account-commands'
import type { TeamFolderPlan } from './team-folder-plan'

export type FolderListers = {
  /** The accounts of the owner and admins, who can open every project. */
  all: readonly number[]
  /** Every person's account, to take a list away from. */
  people: readonly number[]
}

/** The folders around projects, each with the accounts that may list it. */
export function planFolderLists(
  { gates, closed }: TeamFolderPlan,
  shelves: readonly string[],
  all: readonly number[],
  accountsFor: (project: string) => readonly number[]
): Map<string, readonly number[]> {
  const lists = new Map<string, readonly number[]>()
  for (const folder of [...shelves, ...gates.flatMap((gate) => gate.passThrough)]) {
    const projects = new Set(
      [...gates, ...closed]
        .filter(({ path }) => path.startsWith(`${folder}/`))
        .map(({ project }) => project)
    )
    // Where Orca keeps one project's worktrees.
    const [only] = shelves.includes(dirname(folder)) && projects.size === 1 ? projects : []
    lists.set(folder, only === undefined ? all : [...new Set([...all, ...accountsFor(only)])])
  }
  return lists
}

export class FolderLists {
  private readonly applied = new Map<string, string>()

  constructor(private readonly run: AccountCommand) {}

  async apply(
    lists: ReadonlyMap<string, readonly number[]>,
    people: readonly number[]
  ): Promise<void> {
    for (const path of this.applied.keys()) {
      if (!lists.has(path)) {
        await this.set(path, [], people)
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
    const found = await lstat(path).catch(() => null)
    // Only the server's own folders: a person could point any other one elsewhere.
    if (!found?.isDirectory() || found.uid !== process.getuid?.()) {
      return
    }
    const others = people.filter((account) => !listers.includes(account))
    const wanted = `${found.ino} ${listers.join(',')} ${others.join(',')}`
    if (this.applied.get(path) === wanted) {
      return
    }
    const allowed = listers.map((account) => `u:${account}:r-x,`).join('')
    const removed = others.length > 0 ? ['-x', others.map((account) => `u:${account}`).join()] : []
    await this.run(SETFACL, [...removed, '-m', `${allowed}g::---,m::rwx,o::--x`, '--', path])
    this.applied.set(path, wanted)
  }
}
