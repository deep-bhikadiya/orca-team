// Orca Team: each person's own account in the server container (ORCA_TEAM_ACCOUNTS=1), and the project
// folders open to it. Off everywhere else, where all programs run as the server's one account.
import type { TeamDirectory } from '../authz/team-directory'
import type { TeamStoreRemote } from '../store/team-store-ops'
import type { TeamProjectFolder } from './team-folder-plan'
import { TeamProjectFolders } from './team-project-folders'
import { PEOPLE_TOOLS, PROJECT_ROOTS, SERVER_HOME } from './account-launch'
import { writeFolderAccounts } from './folder-account-list'
import { publishServerTools } from './server-tools'
import { shareSignIns } from './shared-sign-ins'
import { openWayToHomes, preparePersonHome } from './team-homes'
import { adoptServerTranscripts, mirrorTranscripts } from './transcript-mirror'

export class TeamAccounts {
  private readonly uids = new Map<string, number>()
  private readonly projectUids = new Map<string, number>()
  private readonly folders: TeamProjectFolders
  private shared: Promise<void> | null = null

  constructor(
    private readonly deps: {
      store: Pick<TeamStoreRemote, 'ensureUserAccounts' | 'ensureProjectAccount'>
      directory: Pick<TeamDirectory, 'activeUserIdsFor' | 'owner'>
      projectFolders: () => Promise<TeamProjectFolder[]>
      userDataPath: string
    }
  ) {
    this.folders = new TeamProjectFolders({
      folders: deps.projectFolders,
      accountsFor: (project) =>
        deps.directory
          .activeUserIdsFor(project)
          .map((id) => this.uids.get(id))
          .filter((uid) => uid !== undefined),
      projectAccount: (project) => this.projectAccount(project),
      list: (folders) => writeFolderAccounts(deps.userDataPath, folders),
      roots: PROJECT_ROOTS,
      serverHome: SERVER_HOME
    })
  }

  /** Known once the person's home is ready, so nothing starts under an account without one. */
  accountOf(userId: string): number | undefined {
    return this.uids.get(userId)
  }

  /** The folders open to a project's people, once they match the access there is now. */
  async openFolders(project: string): Promise<readonly string[]> {
    await this.folders.settled()
    return this.folders.openFor(project)
  }

  /** The account Orca's own work in a project runs under, with its home ready. */
  private async projectAccount(project: string): Promise<number> {
    const known = this.projectUids.get(project)
    if (known !== undefined) {
      return known
    }
    const uid = await this.deps.store.ensureProjectAccount(project)
    await preparePersonHome(uid)
    this.projectUids.set(project, uid)
    return uid
  }

  /** The accounts whose files may be a person's conversations: the owner's include the server's old ones. */
  transcriptAccountsOf(userId: string): number[] {
    const uid = this.uids.get(userId)
    const server = process.getuid?.()
    return uid === undefined
      ? []
      : this.deps.directory.owner()?.id === userId && server !== undefined
        ? [uid, server]
        : [uid]
  }

  /** Matches accounts and folders to the people and projects there are now. */
  async sync(): Promise<void> {
    try {
      await this.update()
    } catch (error) {
      // Folders not updated stay as closed as they were; the next change tries again.
      console.warn('[team] could not update project folders:', error)
    }
  }

  private async update(): Promise<void> {
    this.shared ??= openWayToHomes()
      .then(shareSignIns)
      .catch((error: unknown) => {
        this.shared = null
        console.warn('[team] could not set up shared folders:', error)
      })
    await this.shared
    const accounts = await this.deps.store.ensureUserAccounts()
    // Terminals from before a restart read here where to report agent status now.
    await publishServerTools(this.deps.userDataPath, SERVER_HOME, PEOPLE_TOOLS)
    for (const { userId, uid } of accounts) {
      if (!this.uids.has(userId)) {
        // One person's home must not keep others from working, or folders from closing.
        await this.prepare(userId, uid).catch((error: unknown) =>
          console.warn(`[team] could not prepare account ${uid}:`, error)
        )
      }
    }
    await this.folders.sync()
  }

  private async prepare(userId: string, uid: number): Promise<void> {
    const { isNew } = await preparePersonHome(uid)
    await mirrorTranscripts(uid)
    if (isNew && this.deps.directory.owner()?.id === userId) {
      await adoptServerTranscripts(uid)
    }
    this.uids.set(userId, uid)
  }
}
