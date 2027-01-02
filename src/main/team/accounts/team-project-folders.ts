// Orca Team: opens each project's folder for the accounts of the people who have the project, and for
// nobody else. The project's top folder is the gate: it names its people, and everything in it is
// open to whoever gets through, so people can work on each other's files. The server owns the gates.
import { NO_PROJECT_SHELF, ORCA_AS, PEOPLE_ROOT } from './account-launch'
import { folderIdentity, gateEntries, openInside } from './folder-gate'
import type { FolderAccount } from './folder-account-list'
import { assignFolders, type FolderToClose } from './folder-assignment'
import { FolderLists, entriesOf, planFolderLists, type FolderListers } from './folder-lists'
import type { ProjectsNow } from './ended-projects'
import type { KeptFolders } from './kept-folders'
import { foundFolders, leftFolders, realFolder, withoutDeleted } from './project-folders-on-disk'
import { openToAccount } from './worktree-place'
import { lstat, mkdir, realpath } from 'node:fs/promises'
import { dirname } from 'node:path'
import {
  SETFACL,
  keepSticky,
  letPeopleThrough,
  runAccountCommand,
  type AccountCommand
} from './account-commands'
import type { TeamFolderGate, TeamProjectFolder } from './team-folder-plan'

/** Who can no longer enter a folder. `lost` is null when the server just started and can't know. */
export type EndedFolder = {
  path: string
  project: string | null
  kept: readonly number[]
  lost: readonly number[] | null
}

export type TeamProjectFoldersDeps = {
  /** Every project's folders on this server, worktrees included. */
  folders: () => Promise<TeamProjectFolder[]>
  /** The account numbers of everyone who may work in a project. */
  accountsFor: (project: string) => readonly number[]
  peopleFor: (project: string) => string[]
  /** Who may list the folders around projects. */
  listers: () => FolderListers
  /** The account of Orca's own programs in a project. */
  projectAccount: (project: string) => Promise<number>
  /** The folders that ever had an account, so that one that drops off the list keeps it. */
  kept: Pick<KeptFolders, 'load' | 'keep'>
  /** Tells everything that starts programs which folders have an account. */
  list: (folders: readonly FolderAccount[]) => Promise<void>
  /** Told once the folders are closed, so nothing can enter them while programs are being stopped. Also
   *  without any, since something may be left to do from before. */
  ended: (folders: readonly EndedFolder[], projects: ProjectsNow) => Promise<void>
  /** Told when a folder opens. Git was refused in it until then. */
  opened: (project: string) => void
  roots: readonly string[]
  /** Folders in a root that hold everyone's projects or worktrees. */
  shelves: readonly string[]
  /** The home folder people's projects may be under; the rest of it stays private. */
  serverHome: string
  run?: AccountCommand
}

export class TeamProjectFolders {
  private readonly applied = new Map<string, string>()
  private readonly openTo = new Map<string, string>()
  /** The folders shut again, each as it was then. */
  private readonly shut = new Map<string, string>()
  /** The accounts each folder was last open to. */
  private readonly entered = new Map<string, readonly number[]>()
  private ended: EndedFolder[] = []
  /** By folder: the projects of those that may still be open to people who lost them. */
  private readonly unsettled = new Map<string, string>()
  private started = false
  private closedProjects = new Set<string>()
  /** The folders people may pass through, each as it was then. */
  private readonly passable = new Map<string, string>()
  private readonly lists = new FolderLists((file, args) => this.run(file, args))
  private readonly reported = new Set<string>()
  private running: Promise<void> | null = null
  private queued: Promise<void> | null = null

  constructor(private readonly deps: TeamProjectFoldersDeps) {}

  /** Resolves once folders match the access people have now. Calls made during a run share the next. */
  sync(): Promise<void> {
    if (!this.running) {
      this.running = this.apply().finally(() => {
        this.running = null
      })
      return this.running
    }
    this.queued ??= this.running
      .catch(() => {})
      .then(() => {
        this.queued = null
        return this.sync()
      })
    return this.queued
  }

  /** Resolves once no run is under way or waiting. */
  async settled(): Promise<void> {
    while (this.running) {
      await (this.queued ?? this.running).catch(() => {})
    }
  }

  /** The folders open to a project's people now. */
  openFor(project: string): string[] {
    return [...this.openTo].filter(([, owner]) => owner === project).map(([path]) => path)
  }

  /** Whether none of a project's folders is one to open, until they change. */
  staysClosed(project: string): boolean {
    return this.closedProjects.has(project)
  }

  /** The open project folder that `folder` is in; undefined for one that was made again since. */
  async openAround(folder: string): Promise<{ path: string; project: string } | undefined> {
    const real = await realpath(folder).catch(() => folder)
    const [path, project] =
      [...this.openTo].find(([gate]) => real === gate || real.startsWith(`${gate}/`)) ?? []
    const found = path && (await lstat(path).catch(() => null))
    return found && project && this.applied.get(path)?.startsWith(`${folderIdentity(found)} `)
      ? { path, project }
      : undefined
  }

  private async apply(): Promise<void> {
    const failures: unknown[] = []
    this.unsettled.clear()
    const { roots, shelves, accountsFor, peopleFor } = this.deps
    const accounts = new Map<string, number | undefined>()
    const added = await this.deps.folders()
    for (const project of new Set(added.map((folder) => folder.project))) {
      const account = await this.deps.projectAccount(project).catch((error: unknown) => {
        failures.push(error)
        this.unsettled.set(project, project)
        return undefined
      })
      accounts.set(project, account)
    }
    const found = await foundFolders(added, accounts)
    const keptBefore = await withoutDeleted(
      await this.deps.kept.load(),
      accounts,
      roots,
      shelves,
      process.getuid?.()
    )
    const { plan, gates, toClose, listed, kept } = assignFolders({
      folders: [...found, ...(await leftFolders(keptBefore, found, accounts, roots))],
      accounts,
      kept: keptBefore,
      roots,
      shelves,
      server: process.getuid?.(),
      peopleFor
    })
    const opening = new Set(plan.gates.map(({ project }) => project))
    this.closedProjects = new Set(
      plan.closed.map(({ project }) => project).filter((project) => !opening.has(project))
    )
    // Closing first: a folder that became mixed up with another project must not stay open.
    for (const folder of toClose) {
      await this.close(folder).catch((error: unknown) => {
        failures.push(error)
        const project = listed.find(({ path }) => path === folder.path)?.project
        if (project) {
          this.unsettled.set(folder.path, project)
        }
      })
    }
    // Such as a worktree that is a link now: its path must not count as an open folder.
    const gatePaths = new Set(plan.gates.map((gate) => gate.path))
    for (const path of this.openTo.keys()) {
      if (!gatePaths.has(path)) {
        this.openTo.delete(path)
        this.applied.delete(path)
      }
    }
    await this.deps.kept.keep(kept)
    // Before any folder opens: from then on its people can change what a program there does.
    await this.deps.list(listed.map(({ path, account }) => ({ path, account })))
    for (const { gate, account } of gates) {
      await this.open(gate, account).catch((error: unknown) => failures.push(error))
    }
    if (gates.length > 0) {
      await this.openShelves().catch((error: unknown) => failures.push(error))
    }
    const { all, people } = this.deps.listers()
    const lists = await planFolderLists(plan, shelves, all, accountsFor)
    for (const path of lists.keys()) {
      // What is in it was not shut yet, so nobody may pass through it either.
      if (!this.passable.has(path)) {
        lists.delete(path)
      }
    }
    await this.lists.apply(lists, people, gatePaths).catch((error: unknown) => failures.push(error))
    this.started = true
    const projects = {
      listed: new Set(accounts.keys()),
      unsettled: new Set(this.unsettled.values())
    }
    await this.deps
      .ended(this.ended.splice(0), projects)
      .catch((error: unknown) => failures.push(error))
    if (failures.length > 0) {
      throw new AggregateError(failures, `${failures.length} project folders could not be updated`)
    }
  }

  private async close({ path, reason, wasOpen }: FolderToClose): Promise<void> {
    if (reason !== 'stray' || wasOpen) {
      this.openTo.delete(path)
      // Also after a restart: what was opened before it is open on disk still.
      const found = wasOpen ? await realFolder(path) : null
      if (found && this.shut.get(path) !== folderIdentity(found)) {
        await this.gate(path, [], found.uid)
        this.shut.set(path, folderIdentity(found))
        this.passable.delete(path)
      }
      this.applied.delete(path)
      this.noteEnded(path, null, [])
    }
    if (!this.reported.has(path)) {
      this.reported.add(path)
      console.warn(
        reason === 'removed'
          ? `[team] ${path} is closed: its project is no longer on this server`
          : `[team] ${path} is not opened to people's own accounts: keep each project in its own folder under ${this.deps.roots.join(' or ')}`
      )
    }
  }

  private async open(
    { path, project, passThrough }: TeamFolderGate,
    projectAccount: number
  ): Promise<void> {
    const accounts = [...new Set([projectAccount, ...this.deps.accountsFor(project)])].toSorted(
      (a, b) => a - b
    )
    const found = await lstat(path)
    const owner = found.uid
    if (owner !== projectAccount && owner !== process.getuid?.()) {
      throw new Error(`${path} is owned by account ${owner}, so it stays closed to everyone else`)
    }
    const wanted = `${folderIdentity(found)} ${accounts.join(',')}`
    if (this.applied.get(path) === wanted) {
      return
    }
    const isNew = !this.applied.get(path)?.startsWith(`${folderIdentity(found)} `)
    if (isNew) {
      this.applied.delete(path)
      this.openTo.delete(path)
    }
    this.passable.delete(path)
    this.shut.delete(path)
    this.unsettled.set(path, project)
    // First the way in: the project's account must reach the folder to open one of its own.
    await this.makeWay(path, passThrough, projectAccount)
    if (isNew) {
      // New here, or replaced: shut the gate, then open what is behind it.
      await this.gate(path, [], owner)
      this.unsettled.delete(path)
      await openInside(path, owner, (file, args) => this.run(file, args))
      // Not a bot's home: its agent changes the files there that the server made.
      if (dirname(path) === NO_PROJECT_SHELF) {
        await keepSticky(path)
      }
    }
    await this.gate(path, accounts, owner)
    this.unsettled.delete(path)
    this.applied.set(path, wanted)
    this.noteEnded(path, project, accounts)
    this.openTo.set(path, project)
    if (isNew) {
      this.deps.opened(project)
    }
  }

  private async makeWay(
    path: string,
    passThrough: readonly string[],
    projectAccount: number
  ): Promise<void> {
    for (const above of [this.deps.serverHome, ...passThrough]) {
      await this.letThrough(above, path)
    }
    // Git removes and moves worktrees under the project's account, in the folder that holds them.
    const [root, parent, ...higher] = passThrough
    if (parent && parent !== root) {
      await openToAccount(parent, projectAccount)
    }
    // They hold other folders of the server, which a project beside those must not move.
    for (const folder of higher) {
      await keepSticky(folder)
    }
  }

  /** A project's first worktree goes on a shelf, which its account must be able to reach by then. */
  private async openShelves(): Promise<void> {
    for (const shelf of this.deps.shelves) {
      await mkdir(shelf, { recursive: true, mode: 0o711 })
      for (const above of [this.deps.serverHome, ...this.deps.roots, shelf]) {
        await this.letThrough(above, shelf)
      }
    }
  }

  private noteEnded(path: string, project: string | null, kept: readonly number[]): void {
    const before = this.entered.get(path) ?? []
    this.entered.set(path, kept)
    const lost = before.filter((account) => !kept.includes(account))
    if (!this.started || lost.length > 0) {
      this.ended.push({ path, project, kept, lost: this.started ? lost : null })
    }
  }

  /** People may pass through `folder` to a project but not see what else is in it. */
  private async letThrough(folder: string, project: string): Promise<void> {
    if (!(project === folder || project.startsWith(`${folder}/`))) {
      return
    }
    const identity = folderIdentity(await lstat(folder))
    if (this.passable.get(folder) === identity) {
      return
    }
    // It may have been a project itself, or a folder more people could list: nobody keeps that access.
    const { people } = this.deps.listers()
    if (people.length > 0) {
      await this.run(SETFACL, ['-x', entriesOf(people), '--', folder])
    }
    await letPeopleThrough(
      folder,
      (child) => child === PEOPLE_ROOT || this.applied.has(child) || this.passable.has(child)
    )
    if (this.deps.shelves.includes(folder)) {
      await keepSticky(folder)
    }
    this.passable.set(folder, identity)
  }

  /** Only a folder's owner can say who enters it: the server, or the project's account for a worktree. */
  private async gate(path: string, accounts: readonly number[], owner: number): Promise<void> {
    if (owner === process.getuid?.()) {
      await this.run(SETFACL, ['--set', gateEntries(accounts), '--', path])
    } else {
      const entries = gateEntries(accounts, owner)
      await this.run(ORCA_AS, [String(owner), '--', SETFACL, '--set', entries, '--', path])
    }
  }

  private run(file: string, args: string[]): Promise<string> {
    return (this.deps.run ?? runAccountCommand)(file, args)
  }
}
