// Orca Team: each person's own account in the server container (ORCA_TEAM_ACCOUNTS=1), and the project
// folders open to it. Off everywhere else, where all programs run as the server's one account.
import { join } from 'node:path'
import { isPathInsideOrEqual } from '../../../shared/file-access/cross-platform-path'
import type { TeamDirectory } from '../authz/team-directory'
import type { TeamStoreRemote } from '../store/team-store-ops'
import type { TeamProjectFolder } from './team-folder-plan'
import { ChatMoves, setChatMoves } from './chat-moves'
import { EndedAccess, type StoppedTeamWork } from './ended-access'
import { EndedProjects } from './ended-projects'
import { TeamProjectFolders } from './team-project-folders'
import {
  BOT_HOMES,
  PEOPLE_TOOLS,
  PROJECT_ROOTS,
  PROJECT_SHELVES,
  QUESTIONS_ACCOUNT,
  SERVER_HOME
} from './account-launch'
import { listedFolderAccounts } from './folder-account-list'
import { KeptFolders, type KeptFolder } from './kept-folders'
import { chatsByPerson, sharedProject, withOwnChats } from './own-chats'
import { ProgramAccounts } from './program-accounts'
import { FolderPeople, ProjectPeople } from './project-people'
import { RetryWait } from './retry-wait'
import { AddedAccounts } from './added-accounts'
import { publishServerTools } from './server-tools'
import { openToReadersSoon } from './shared-file-rights'
import { shareSignIns } from './shared-sign-ins'
import {
  openWayToHomes,
  prepareCodexAccounts,
  preparePersonHome,
  setBotAccounts
} from './team-homes'
import { adoptServerTranscripts, mirrorTranscripts } from './transcript-mirror'

const FOLDERS = 'could not update project folders'
const FOLDER_PEOPLE = "could not save who has each project's folders"

export class TeamAccounts {
  private readonly uids = new Map<string, number>()
  private readonly preparing = new Map<string, Promise<void>>()
  /** Of the projects whose home is ready. */
  private readonly projectUids = new Map<string, number>()
  /** Of every project that ever got one. */
  private readonly savedProjectUids = new Map<string, number>()
  private readonly preparingProjects = new Map<string, Promise<number>>()
  readonly folders: TeamProjectFolders
  private readonly kept: KeptFolders
  private readonly endedAccess: EndedAccess
  private readonly people: ProjectPeople
  private readonly folderPeople: FolderPeople
  private readonly endedProjects: EndedProjects
  private readonly added: AddedAccounts
  private readonly programs: ProgramAccounts
  private shared: Promise<void> | null = null
  private questions: Promise<void> | null = null
  private listed: readonly TeamProjectFolder[] = []
  private readonly retry = new RetryWait(() => void this.sync())

  constructor(
    private readonly deps: {
      store: Pick<
        TeamStoreRemote,
        'ensureUserAccounts' | 'ensureProjectAccount' | 'listProjectAccounts'
      >
      directory: Pick<
        TeamDirectory,
        | 'activeUserIdsFor'
        | 'botPerson'
        | 'isBotHome'
        | 'noteOwnChats'
        | 'owner'
        | 'ready'
        | 'terminalOwner'
        | 'user'
      >
      projectFolders: () => Promise<TeamProjectFolder[]>
      /** The folder of a project that is one workspace, such as a chat without a project. */
      workspaceFolder: (project: string) => string | undefined
      userDataPath: string
      /** Work of a person's that was stopped because they lost its project. */
      onStopped: (userId: string, work: readonly StoppedTeamWork[]) => void
      onFolderOpened: (project: string) => void
    }
  ) {
    this.endedAccess = new EndedAccess({
      people: this.uids,
      isActive: (userId) => this.isActive(userId),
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
    this.people = new ProjectPeople(
      join(deps.userDataPath, 'orca-team', 'project-people.json'),
      (project) => this.usersOf(project)
    )
    this.folderPeople = new FolderPeople(
      join(deps.userDataPath, 'orca-team', 'folder-people.json'),
      (account) => {
        const project = this.projectOfAccount(account)
        return project === undefined ? [] : this.usersOf(project)
      }
    )
    setBotAccounts((account) => this.isBot(this.projectOfAccount(account)))
    this.endedProjects = new EndedProjects({
      people: this.people,
      folderPeople: this.folderPeople,
      accountOf: (project) => this.savedProjectUids.get(project),
      isBot: (project) => this.isBot(project),
      openFolders: (project) => this.folders.openFor(project),
      codexAccounts: () => this.added.codexIds()
    })
    this.programs = new ProgramAccounts(deps, this.uids, this.savedProjectUids, (project) =>
      this.folders.openFor(project)
    )
    this.folders = new TeamProjectFolders({
      folders: () => this.listFolders(),
      accountsFor: (project) => this.accountsFor(project),
      peopleFor: (project) => deps.directory.activeUserIdsFor(project),
      kept: this.kept,
      listers: () => ({
        all: [...this.uids]
          .filter(([id]) => this.isActive(id) && deps.directory.user(id)?.role !== 'member')
          .map(([, uid]) => uid),
        people: [...this.uids.values()]
      }),
      projectAccount: async (project) => {
        await this.notePeople(project)
        return this.projectAccount(project)
      },
      list: async (folders) => {
        await this.programs.list(folders, this.listed)
        await this.saved(FOLDER_PEOPLE, this.folderPeople.noteFolders(folders))
      },
      ended: async (folders, projects) => {
        await this.endedAccess.end(folders).finally(() => this.endedProjects.finish(projects))
      },
      opened: deps.onFolderOpened,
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
    return this.savedProjectUids.get(this.sharedBy(project))
  }

  /** The project whose account and folder a project has: a person's chats without one share theirs. */
  sharedBy(project: string): string {
    return sharedProject(project, this.deps.workspaceFolder(project))
  }

  projectOfAccount(account: number): string | undefined {
    return [...this.savedProjectUids].find(([, uid]) => uid === account)?.[0]
  }

  /** Also one so new that nobody noted yet whose it is. */
  private isBot(project: string | undefined): boolean {
    return (
      this.deps.directory.isBotHome(project) ||
      this.listed.some((it) => it.project === project && it.path.startsWith(`${BOT_HOMES}/`))
    )
  }

  /** Whose leaving ends what the project's account runs. A bot works for one person. Admins can open its home
   *  too, but it goes on when one of them comes or goes: every bot would start anew each time. */
  private usersOf(project: string): string[] {
    const { directory } = this.deps
    if (!this.isBot(project)) {
      return directory.activeUserIdsFor(project)
    }
    const person = directory.botPerson(project)
    return person?.status === 'active' ? [person.id] : []
  }

  private accountsFor(project: string): number[] {
    return this.deps.directory
      .activeUserIdsFor(project)
      .map((id) => this.uids.get(id))
      .filter((uid) => uid !== undefined)
  }

  private async listFolders(): Promise<TeamProjectFolder[]> {
    const each = await this.deps.projectFolders()
    this.deps.directory.noteOwnChats(chatsByPerson(each))
    const folders = withOwnChats(each)
    this.listed = folders
    const situation = folders.map(({ project, path }) =>
      [path, project, ...this.accountsFor(project)].join(' ')
    )
    this.retry.given(situation.toSorted().join('\n'))
    return folders
  }

  private notePeople(...projects: string[]): Promise<void> {
    return this.saved('could not save who has each project', this.people.note(...projects))
  }

  /** Never in the way of closing a folder: without the file, only a restart forgets who left. */
  private async saved(saving: string, noted: Promise<void>): Promise<void> {
    await noted.then(
      () => this.retry.worked(saving),
      (error: unknown) => this.retry.failed(saving, error)
    )
  }

  private isActive(userId: string): boolean {
    return this.deps.directory.user(userId)?.status === 'active'
  }

  /** The folders open to a project's people, once they match the access there is now. */
  async openFolders(project: string): Promise<readonly string[]> {
    await this.folders.settled()
    const shared = this.sharedBy(project)
    const open = this.folders.openFor(shared)
    const own = shared === project ? undefined : this.deps.workspaceFolder(project)
    return own && open.length > 0 ? [own] : open
  }

  /** Every folder that has or had a project's account, removed projects' included. */
  keptFolders(): Promise<KeptFolder[]> {
    return this.kept.load()
  }

  /** The account a project's chats run under, or undefined while its home or its folder is not ready.
   *  'closed' for a folder that never opens as it is, such as one that spans several projects. */
  async chatAccount(asked: string): Promise<number | 'closed' | undefined> {
    const project = this.sharedBy(asked)
    const ready = async (): Promise<number | undefined> =>
      this.folders.openFor(project).length > 0 && !(await this.endedProjects.isEnding(project))
        ? this.projectUids.get(project)
        : undefined
    const uid = await ready()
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

  /** Resolves once a project's folder is open to its people, also one that was only just made. `account` is
   *  the project's, for something that is about to start under it. */
  async readyFolder(folder: string, account?: number): Promise<void> {
    if (!PROJECT_ROOTS.some((root) => isPathInsideOrEqual(root, folder))) {
      return
    }
    const starting = account === undefined ? undefined : this.projectOfAccount(account)
    const isEnding = async (): Promise<boolean> =>
      starting !== undefined && (await this.endedProjects.isEnding(starting))
    if ((await isEnding()) || !(await this.folders.openAround(folder))) {
      await this.sync()
    }
    if (await isEnding()) {
      throw new Error("This project's folder is not open yet. Try again in a moment.")
    }
    const open = await this.folders.openAround(folder)
    const own = open && this.projectUids.get(open.project)
    if (open && own !== undefined) {
      await openToReadersSoon(open.path, own, this.accountsFor(open.project))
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
    const following = `could not follow the conversations of account ${uid}`
    try {
      await mirrorTranscripts(uid)
      this.retry.worked(following)
    } catch (error) {
      // The project's folder can open all the same.
      this.preparingProjects.delete(project)
      this.retry.failed(following, error)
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
      this.retry.worked(FOLDERS)
    } catch (error) {
      this.retry.failed(FOLDERS, error)
    }
  }

  private async update(): Promise<void> {
    // Before it knows its people, everyone would seem to have lost everything.
    await this.deps.directory.ready
    // At once: a first run can take long, and someone who gets a project in the meantime may lose it again.
    await this.notePeople(...(await this.people.projects()))
    await this.saved(FOLDER_PEOPLE, this.folderPeople.noteFolders())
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
        const preparing = `could not prepare account ${uid}`
        await this.prepareOnce(userId, uid).then(
          () => this.retry.worked(preparing),
          (error: unknown) => this.retry.failed(preparing, error)
        )
      }
    }
    this.questions ??= this.prepareQuestions()
    await this.questions
    await this.endedAccess.stopInactive()
    await this.folders.sync().finally(() => this.programs.updateViews())
  }

  private async prepareCodex(): Promise<void> {
    for (const uid of [QUESTIONS_ACCOUNT, ...this.projectUids.values()]) {
      await prepareCodexAccounts(uid, this.added.codexIds())
    }
  }

  private async prepareQuestions(): Promise<void> {
    const preparing = 'could not prepare the account for questions outside projects'
    try {
      await preparePersonHome(QUESTIONS_ACCOUNT, this.added.codexIds())
      this.retry.worked(preparing)
    } catch (error) {
      this.questions = null
      this.retry.failed(preparing, error)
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
