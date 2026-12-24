// Orca Team: keeps the list of folder accounts, and what each account sees of the server, up to date.
import { readFolderAccounts } from '@orca/process-host/folder-accounts'
import type { TeamDirectory } from '../authz/team-directory'
import { writeFolderAccounts, type FolderAccount } from './folder-account-list'
import { ownViews } from './own-view'
import { areOwnViewsOn, type OwnViews } from './own-view-launch'
import { packageStores } from './package-stores'
import type { TeamProjectFolder } from './team-folder-plan'

export class ProgramAccounts {
  private write: ((views?: OwnViews) => Promise<void>) | null = null
  /** One write at a time: they replace the same file. */
  private last: Promise<void> = Promise.resolve()

  constructor(
    private readonly deps: {
      userDataPath: string
      directory: Pick<TeamDirectory, 'activeUserIdsFor' | 'user'>
    },
    private readonly people: ReadonlyMap<string, number>,
    private readonly projects: ReadonlyMap<string, number>,
    private readonly openFor: (project: string) => readonly string[]
  ) {}

  async list(
    folders: readonly FolderAccount[],
    projectFolders: readonly TeamProjectFolder[]
  ): Promise<void> {
    const { userDataPath } = this.deps
    const stores = await packageStores(projectFolders, (project) => this.projects.get(project))
    const write = (views?: OwnViews): Promise<void> =>
      writeFolderAccounts(userDataPath, folders, stores, views)
    // Until the folders are matched to the people, everyone keeps the view there was.
    await this.next(() => {
      this.write = write
      return write(areOwnViewsOn() ? readFolderAccounts()?.views : undefined)
    })
  }

  /** Once the folders are open to the people there are now, and closed to the others. */
  async updateViews(): Promise<void> {
    if (areOwnViewsOn()) {
      await this.next(async () => this.write?.(this.views()))
    }
  }

  private next(write: () => Promise<void>): Promise<void> {
    const done = this.last.catch(() => {}).then(write)
    this.last = done
    return done
  }

  private views(): OwnViews {
    const { directory } = this.deps
    return ownViews({
      people: this.people,
      projects: this.projects,
      roleOf: (userId) => {
        const user = directory.user(userId)
        return user?.status === 'active' ? user.role : undefined
      },
      peopleOf: (project) => directory.activeUserIdsFor(project),
      openFor: this.openFor
    })
  }
}
