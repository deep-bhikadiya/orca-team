// Orca Team: each person's own account in the server container (ORCA_TEAM_ACCOUNTS=1), and the project
// folders open to it. Off everywhere else, where all programs run as the server's one account.
import type { TeamDirectory } from '../authz/team-directory'
import type { TeamStoreRemote } from '../store/team-store-ops'
import type { TeamProjectFolder } from './team-folder-plan'
import { TeamProjectFolders } from './team-project-folders'
import { PEOPLE_TOOLS, SERVER_HOME } from './account-launch'
import { publishServerTools } from './server-tools'
import { preparePersonHome } from './team-homes'

/** Where a project must be for people's own accounts to open it. */
const PROJECT_ROOTS = ['/workspaces', `${SERVER_HOME}/orca`]

export class TeamAccounts {
  private readonly uids = new Map<string, number>()
  private readonly folders: TeamProjectFolders

  constructor(
    private readonly deps: {
      store: Pick<TeamStoreRemote, 'ensureUserAccounts'>
      directory: Pick<TeamDirectory, 'activeUserIdsFor'>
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
      roots: PROJECT_ROOTS,
      serverHome: SERVER_HOME
    })
  }

  /** Known once the person's home is ready, so nothing starts under an account without one. */
  accountOf(userId: string): number | undefined {
    return this.uids.get(userId)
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
    const accounts = await this.deps.store.ensureUserAccounts()
    // Terminals from before a restart read here where to report agent status now.
    await publishServerTools(this.deps.userDataPath, SERVER_HOME, PEOPLE_TOOLS)
    for (const { userId, uid } of accounts) {
      if (!this.uids.has(userId)) {
        await preparePersonHome(uid)
        this.uids.set(userId, uid)
      }
    }
    await this.folders.sync()
  }
}
