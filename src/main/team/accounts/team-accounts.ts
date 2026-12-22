// Orca Team: each person's own account in the server container (ORCA_TEAM_ACCOUNTS=1), and the project
// folders open to it. Off everywhere else, where all programs run as the server's one account.
import type { TeamDirectory } from '../authz/team-directory'
import type { TeamStoreRemote } from '../store/team-store-ops'
import type { TeamProjectFolder } from './team-folder-plan'
import { TeamProjectFolders } from './team-project-folders'

export const TEAM_ACCOUNTS_ENV = 'ORCA_TEAM_ACCOUNTS'
const SERVER_HOME = '/home/orca'
/** Where a project must be for people's own accounts to open it. */
const PROJECT_ROOTS = ['/workspaces', `${SERVER_HOME}/orca`]

export function areTeamAccountsEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return process.platform === 'linux' && env[TEAM_ACCOUNTS_ENV] === '1'
}

export class TeamAccounts {
  private uids = new Map<string, number>()
  private readonly folders: TeamProjectFolders

  constructor(
    private readonly deps: {
      store: Pick<TeamStoreRemote, 'ensureUserAccounts'>
      directory: Pick<TeamDirectory, 'activeUserIdsFor'>
      projectFolders: () => Promise<TeamProjectFolder[]>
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
    this.uids = new Map(accounts.map(({ userId, uid }) => [userId, uid]))
    await this.folders.sync()
  }
}
