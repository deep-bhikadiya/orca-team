// Orca Team: when somebody loses a project, everything its account runs is stopped, and nothing they had its
// agents leave behind goes on working for them. All its programs share one account, so nobody can tell whose
// they are: a colleague's turn can be cut too. Chats go on with the next message.
import type { AccountCommand } from './account-commands'
import { stopAccount } from './ended-access'
import { breakOutsideLinks } from './outside-links'
import { resetProjectHome } from './project-home-reset'
import type { ProjectPeople } from './project-people'

/** How the projects' folders are after they were matched to the people there are now. */
export type ProjectsNow = {
  listed: ReadonlySet<string>
  /** Their folder could not be closed to whoever lost them yet. */
  unsettled: ReadonlySet<string>
}

export class EndedProjects {
  /** Those that are no longer on the server. Who had them stays known, in case one comes back. */
  private readonly gone = new Set<string>()

  constructor(
    private readonly deps: {
      people: ProjectPeople
      /** The same for each folder, by path: one that is closed now is looked through once it opens again. */
      folderPeople: ProjectPeople
      accountOf: (project: string) => number | undefined
      isBot: (project: string) => boolean
      openFolders: (project: string) => readonly string[]
      codexAccounts: () => readonly string[]
      run?: AccountCommand
    }
  ) {}

  /** Nothing of a project starts under its account while this is true. */
  async isEnding(project: string): Promise<boolean> {
    return (
      (await this.deps.people.lost(project)).length > 0 ||
      (await this.lostFolders(project)).length > 0
    )
  }

  private async lostFolders(project: string): Promise<{ path: string; lost: string[] }[]> {
    const { folderPeople, openFolders } = this.deps
    const folders = await Promise.all(
      openFolders(project).map(async (path) => ({ path, lost: await folderPeople.lost(path) }))
    )
    return folders.filter(({ lost }) => lost.length > 0)
  }

  /** What fails is still to be done the next time, also after a restart. */
  async finish({ listed, unsettled }: ProjectsNow): Promise<void> {
    const failures: unknown[] = []
    for (const project of await this.deps.people.projects()) {
      const isListed = listed.has(project)
      if (!isListed || !unsettled.has(project)) {
        await (isListed ? this.clear(project) : this.stopGone(project)).catch((error: unknown) =>
          failures.push(error)
        )
      }
    }
    if (failures.length > 0) {
      throw new AggregateError(failures, `${failures.length} projects could not be cleared`)
    }
  }

  private async stopGone(project: string): Promise<void> {
    const account = this.deps.accountOf(project)
    if (account !== undefined && !this.gone.has(project)) {
      if (this.deps.isBot(project)) {
        // A deleted bot never comes back, and a project might.
        await this.startAnew(account)
        await this.deps.people.forget(project)
      } else {
        await stopAccount(account, this.deps.run)
      }
      this.gone.add(project)
    }
  }

  private async startAnew(account: number): Promise<void> {
    const { codexAccounts, run } = this.deps
    await stopAccount(account, run)
    await resetProjectHome(account, codexAccounts(), run)
    // Something may have been starting with the old home the first time.
    await stopAccount(account, run)
  }

  private async clear(project: string): Promise<void> {
    const { people, folderPeople, accountOf, openFolders, run } = this.deps
    this.gone.delete(project)
    const lost = await people.lost(project)
    const account = accountOf(project)
    if (account !== undefined && lost.length > 0) {
      await this.startAnew(account)
    }
    const folders = await this.lostFolders(project)
    if (account !== undefined && folders.length > 0) {
      // All of them at once: a worktree's packages are links to the store in another.
      await breakOutsideLinks(account, openFolders(project), run)
      for (const folder of folders) {
        await folderPeople.cleared(folder.path, folder.lost)
      }
    }
    if (lost.length > 0) {
      await people.cleared(project, lost)
    }
  }
}
