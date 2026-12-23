// Orca Team: each person's own account in the server container (ORCA_TEAM_ACCOUNTS=1), and the project
// folders open to it. Off everywhere else, where all programs run as the server's one account.
import { join } from 'node:path'
import { isPathInsideOrEqual } from '../../../shared/file-access/cross-platform-path'
import type { TeamDirectory } from '../authz/team-directory'
import type { TeamStoreRemote } from '../store/team-store-ops'
import type { TeamProjectFolder } from './team-folder-plan'
import { ChatMoves, setChatMoves } from './chat-moves'
import { EndedAccess, type StoppedTeamWork } from './ended-access'
import { TeamProjectFolders } from './team-project-folders'
import { PEOPLE_TOOLS, PROJECT_ROOTS, PROJECT_SHELVES, SERVER_HOME } from './account-launch'
import { listedFolderAccounts, writeFolderAccounts } from './folder-account-list'
import { KeptFolders, type KeptFolder } from './kept-folders'
import { AddedAccounts } from './added-accounts'
import { publishServerTools } from './server-tools'
import { shareSignIns } from './shared-sign-ins'
import { openWayToHomes, prepareCodexAccounts, preparePersonHome } from './team-homes'
import { adoptServerTranscripts, mirrorTranscripts } from './transcript-mirror'

const RETRY_MS = 15_000

export class TeamAccounts {
  private readonly uids = new Map<string, number>()
  private readonly preparing = new Map<string, Promise<void>>()
  /** Of the projects whose home is ready. */
  private readonly projectUids = new Map<string, number>()
  /** Of every project that ever got one. */
  private readonly savedProjectUids = new Map<string, number>()
  private readonly preparingProjects = new Map<string, Promise<number>>()
  private readonly folders: TeamProjectFolders
  private readonly kept: KeptFolders
  private readonly endedAccess: EndedAccess
  private readonly added: AddedAccounts
  private shared: Promise<void> | null = null
  private retry: NodeJS.Timeout | null = null

  constructor(
    private readonly deps: {
      store: Pick<
        TeamStoreRemote,
        'ensureUserAccounts' | 'ensureProjectAccount' | 'listProjectAccounts'
      >
      directory: Pick<TeamDirectory, 'activeUserIdsFor' | 'owner' | 'terminalOwner' | 'user'>
      projectFolders: () => Promise<TeamProjectFolder[]>
      userDataPath: string
      /** Work of a person's that was stopped because they lost its project. */
      onStopped: (userId: string, work: readonly StoppedTeamWork[]) => void
    }
  ) {
    this.endedAccess = new EndedAccess({
      people: this.uids,
      isActive: (userId) => this.isActive(userId),
      projectAccounts: this.projectUids,
      onStopped: deps.onStopped
    })
    this.added = new AddedAccounts(deps.userDataPath, () => this.prepareCodex())
    this.kept = new KeptFolders(join(deps.userDataPath, 'orca-team', 'kept-folders.json'), () =>
      listedFolderAccounts(deps.userDataPath)
    )
    setChatMoves(
      new ChatMoves(
        join(deps.userDataPath, 'orca-team', 'chat-moves.json'),
        (sessionId) => this.starterAccounts(sessionId),
        () => this.kept.load()
      )
    )
    this.folders = new TeamProjectFolders({
      folders: deps.projectFolders,
      accountsFor: (project) =>
        deps.directory
          .activeUserIdsFor(project)
          .map((id) => this.uids.get(id))
          .filter((uid) => uid !== undefined),
      peopleFor: (project) => deps.directory.activeUserIdsFor(project),
      kept: this.kept,
      listers: () => ({
        all: [...this.uids]
          .filter(([id]) => this.isActive(id) && deps.directory.user(id)?.role !== 'member')
          .map(([, uid]) => uid),
        people: [...this.uids.values()]
      }),
      projectAccount: (project) => this.projectAccount(project),
      list: (folders) => writeFolderAccounts(deps.userDataPath, folders),
      ended: (folders) => this.endedAccess.end(folders),
      roots: PROJECT_ROOTS,
      shelves: PROJECT_SHELVES,
      serverHome: SERVER_HOME
    })
  }

  /** Known once the person's home is ready, so nothing starts under an account without one. */
  accountOf(userId: string): number | undefined {
    return this.isActive(userId) ? this.uids.get(userId) : undefined
  }

  /** Git runs under a project's account from the start, long before every home is ready again. */
  async loadProjectAccounts(): Promise<void> {
    for (const { projectId, uid } of await this.deps.store.listProjectAccounts()) {
      this.savedProjectUids.set(projectId, uid)
    }
  }

  /** Its number, also while its home is not ready. */
  accountOfProject(project: string): number | undefined {
    return this.savedProjectUids.get(project)
  }

  projectOfAccount(account: number): string | undefined {
    return [...this.savedProjectUids].find(([, uid]) => uid === account)?.[0]
  }

  private isActive(userId: string): boolean {
    return this.deps.directory.user(userId)?.status === 'active'
  }

  /** The folders open to a project's people, once they match the access there is now. */
  async openFolders(project: string): Promise<readonly string[]> {
    await this.folders.settled()
    return this.folders.openFor(project)
  }

  /** Every folder that has or had a project's account, removed projects' included. */
  keptFolders(): Promise<KeptFolder[]> {
    return this.kept.load()
  }

  /** The account a project's chats run under, or undefined while its home or its folder is not ready.
   *  'closed' for a folder that never opens as it is, such as one that spans several projects. */
  async chatAccount(project: string): Promise<number | 'closed' | undefined> {
    const ready = (): number | undefined =>
      this.folders.openFor(project).length > 0 ? this.projectUids.get(project) : undefined
    const uid = ready()
    if (uid !== undefined) {
      return uid
    }
    // Another run changes nothing for a closed one, and takes long. One under way may.
    await this.folders.settled()
    if (!this.folders.staysClosed(project)) {
      await this.sync()
    }
    return this.folders.staysClosed(project) ? 'closed' : ready()
  }

  /** Resolves once a project's folder is open to its people, also one that was only just made. */
  async readyFolder(folder: string): Promise<void> {
    if (
      PROJECT_ROOTS.some((root) => isPathInsideOrEqual(root, folder)) &&
      !(await this.folders.isOpen(folder))
    ) {
      await this.sync()
    }
  }

  /** The account Orca's own work in a project runs under, with its home ready. Whoever asks at the same
   *  time waits for the same preparation: two of them would break each other's files. */
  private projectAccount(project: string): Promise<number> {
    const known =
      this.preparingProjects.get(project) ??
      this.prepareProject(project).catch((error: unknown) => {
        this.preparingProjects.delete(project)
        throw error
      })
    this.preparingProjects.set(project, known)
    return known
  }

  private async prepareProject(project: string): Promise<number> {
    const uid = await this.deps.store.ensureProjectAccount(project)
    this.savedProjectUids.set(project, uid)
    await preparePersonHome(uid, this.added.codexIds())
    this.projectUids.set(project, uid)
    try {
      await mirrorTranscripts(uid)
    } catch (error) {
      // The project's folder can open all the same.
      this.preparingProjects.delete(project)
      this.retryLater()
      console.warn(`[team] could not follow the conversations of account ${uid}:`, error)
    }
    return uid
  }

  /** Throws while the starter's home isn't ready: their conversations would count as someone else's. */
  private starterAccounts(sessionId: string): number[] {
    const starter = this.deps.directory.terminalOwner(sessionId)
    const accounts = starter ? this.transcriptAccountsOf(starter.id) : []
    if (starter && accounts.length === 0) {
      throw new Error(`the home of ${starter.id}, who started this chat, is not ready`)
    }
    return accounts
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
      console.warn('[team] could not update project folders, retrying:', error)
      this.retryLater()
    }
  }

  private retryLater(): void {
    this.retry ??= setTimeout(() => {
      this.retry = null
      void this.sync()
    }, RETRY_MS).unref()
  }

  private async update(): Promise<void> {
    this.shared ??= openWayToHomes()
      .then(shareSignIns)
      .then(() => this.added.share())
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
        await this.prepareOnce(userId, uid).catch((error: unknown) => {
          console.warn(`[team] could not prepare account ${uid}, retrying:`, error)
          this.retryLater()
        })
      }
    }
    await this.endedAccess.stopInactive()
    await this.folders.sync()
    await this.endedAccess.finish()
  }

  private async prepareCodex(): Promise<void> {
    for (const uid of [...this.uids.values(), ...this.projectUids.values()]) {
      await prepareCodexAccounts(uid, this.added.codexIds())
    }
  }

  /** Updates can overlap, and two of them setting up one home would break each other's files. */
  private prepareOnce(userId: string, uid: number): Promise<void> {
    const pending =
      this.preparing.get(userId) ??
      this.prepare(userId, uid).finally(() => this.preparing.delete(userId))
    this.preparing.set(userId, pending)
    return pending
  }

  private async prepare(userId: string, uid: number): Promise<void> {
    const { isNew } = await preparePersonHome(uid, this.added.codexIds())
    await mirrorTranscripts(uid)
    if (isNew && this.deps.directory.owner()?.id === userId) {
      await adoptServerTranscripts(uid)
    }
    this.uids.set(userId, uid)
  }
}
