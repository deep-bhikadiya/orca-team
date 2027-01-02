// Orca Team: who each paired device belongs to, kept in memory so RPC admission can check it on every
// call without waiting on the store. Devices with no link were paired by the owner (`orca pair`).
import type { TeamAgentLimits } from '#shared/team/agent-limits'
import type { TeamAccessEnded } from '../../../shared/team/team-access'
import { ownChatsOf } from '../accounts/own-chats'
import type { TeamBotHome } from '../store/team-store-bot-homes'
import type {
  TeamDeviceLink,
  TeamProjectAccess,
  TeamRole,
  TeamUser
} from '../store/team-store-types'
import {
  TeamTerminalOwners,
  type OwnedTerminal,
  type StartedTerminal,
  type TerminalLevel
} from './team-terminal-owners'

export type TeamDevicePrincipal =
  | { kind: 'owner-pairing' }
  | { kind: 'member'; userId: string; role: TeamRole; status: 'active' | TeamAccessEnded }
  /** Team mode is on but the directory has not loaded yet: refuse rather than guess. */
  | { kind: 'unknown' }

type TerminalGrant = { userId: string; agentSessionId: string; level: TerminalLevel }

type RolePermissions = Partial<Record<TeamRole, readonly string[]>>

export type TeamDirectoryUser = Pick<
  TeamUser,
  'id' | 'role' | 'status' | 'email' | 'displayName' | 'gitName' | 'gitEmail'
>

export class TeamDirectory {
  private loaded = false
  private readonly firstLoad = Promise.withResolvers<void>()
  /** Settles once the first load lands; before that, a missing person or owner means nothing. */
  readonly ready = this.firstLoad.promise
  private readonly users = new Map<string, TeamDirectoryUser>()
  private readonly links = new Map<string, Pick<TeamDeviceLink, 'userId' | 'revokedAt'>>()
  /** A device that forked from (or is a child of) a linked one: its own id → the ids that decide it. */
  private readonly aliases = new Map<string, readonly (string | undefined)[]>()
  private readonly projects = new Map<string, Set<string>>()
  /** The project of each bot's home, and of each group of bots, with the person it belongs to. */
  private readonly botHomes = new Map<string, string | null>()
  /** What `projectsOf` answered since any of this last changed. */
  private readonly openTo = new Map<string, ReadonlySet<string>>()
  private ownChats: ReadonlyMap<string, ReadonlySet<string>> = new Map()
  private readonly terminals = new TeamTerminalOwners()

  private rolePermissions: RolePermissions = {}
  private limits: TeamAgentLimits = {}

  /** `projectOfTerminal`: undefined for a terminal outside any project, and for one that is gone. */
  constructor(
    private readonly projectOfTerminal: (handle: string) => string | undefined = () => undefined,
    private readonly projectOfChat: (sessionId: string) => string | undefined = () => undefined
  ) {}

  get isLoaded(): boolean {
    return this.loaded
  }

  /** What members may use with each agent. It limits nobody else. */
  get agentLimits(): TeamAgentLimits {
    return this.limits
  }

  /** Takes the store's current state and names the known people whose access it changed. */
  replace(
    users: readonly TeamUser[],
    links: readonly TeamDeviceLink[],
    projectAccess: readonly Pick<TeamProjectAccess, 'userId' | 'projectId'>[] = [],
    terminals: {
      owners?: readonly OwnedTerminal[]
      grants?: readonly TerminalGrant[]
    } = {},
    rolePermissions: RolePermissions = {},
    botHomes: readonly TeamBotHome[] = [],
    agentLimits: TeamAgentLimits = {}
  ): string[] {
    const before = new Map([...this.users.keys()].map((id) => [id, this.accessOf(id)]))
    this.rolePermissions = rolePermissions
    this.limits = agentLimits
    this.users.clear()
    this.links.clear()
    this.projects.clear()
    this.openTo.clear()
    this.terminals.load(terminals.owners ?? [], terminals.grants ?? [])
    for (const { projectId, userId } of botHomes) {
      this.noteBotHome(projectId, userId)
    }
    for (const grant of projectAccess) {
      const granted = this.projects.get(grant.userId) ?? new Set<string>()
      granted.add(grant.projectId)
      this.projects.set(grant.userId, granted)
    }
    for (const user of users) {
      this.users.set(user.id, directoryUser(user))
    }
    for (const link of links) {
      this.links.set(link.deviceId, { userId: link.userId, revokedAt: link.revokedAt })
    }
    this.loaded = true
    this.firstLoad.resolve()
    return [...before].filter(([id, access]) => this.accessOf(id) !== access).map(([id]) => id)
  }

  /** Everything that decides what a person may see or do, as one comparable value. */
  private accessOf(userId: string): string {
    const user = this.users.get(userId)
    return JSON.stringify([
      user?.role,
      user?.status,
      user && this.rolePermissions[user.role]?.toSorted(),
      [...this.projectsOf(userId)].toSorted(),
      this.terminals.grantsOf(userId).toSorted(),
      user?.role === 'member' && this.limits
    ])
  }

  /** Records a link the moment sign-in makes it, before the next full reload. */
  noteLink(deviceId: string, user: TeamUser): void {
    this.users.set(user.id, directoryUser(user))
    this.links.set(deviceId, { userId: user.id, revokedAt: null })
  }

  /** Remembers which ids decide a device, so code that knows only its id (attribution) finds its person. */
  noteDeviceIds(deviceIds: readonly (string | undefined)[]): void {
    const [own] = deviceIds
    if (own && deviceIds.length > 1) {
      this.aliases.set(own, deviceIds)
    }
  }

  principalForDevice(deviceId: string): TeamDevicePrincipal {
    return this.principalFor(this.aliases.get(deviceId) ?? [deviceId])
  }

  user(userId: string): TeamDirectoryUser | undefined {
    return this.users.get(userId)
  }

  everyone(): TeamDirectoryUser[] {
    return [...this.users.values()]
  }

  /** The projects (repo ids, or `folder:<id>`) a member was granted, the homes of their bots, and their chats
   *  without a project. */
  projectsOf(userId: string): ReadonlySet<string> {
    const known = this.openTo.get(userId)
    if (known) {
      return known
    }
    const projects = new Set([
      ...(this.projects.get(userId) ?? []),
      ...(this.ownChats.get(userId) ?? [])
    ])
    for (const home of this.botHomes.keys()) {
      // A bot acts as its person, so a grant never opens someone else's.
      if (this.botPerson(home)?.id === userId) {
        projects.add(home)
      } else {
        projects.delete(home)
      }
    }
    this.openTo.set(userId, projects)
    return projects
  }

  /** Records whose bot's home a project is. The first person stays. */
  noteBotHome(projectId: string, userId: string | null): void {
    this.botHomes.set(projectId, this.botHomes.get(projectId) ?? userId)
    this.openTo.clear()
  }

  isBotHome(projectId: string | undefined): boolean {
    return projectId !== undefined && this.botHomes.has(projectId)
  }

  /** The person whose bot has this home. One from before anyone noted who made it is the server owner's. */
  botPerson(projectId: string | undefined): TeamDirectoryUser | undefined {
    if (projectId === undefined || !this.botHomes.has(projectId)) {
      return undefined
    }
    const userId = this.botHomes.get(projectId)
    return userId ? this.users.get(userId) : this.owner()
  }

  /** The person whose bot has this chat; undefined for a chat that is not a bot's. */
  personOfBotChat(sessionId: string): TeamDirectoryUser | undefined {
    return this.botPerson(this.projectOfChat(sessionId))
  }

  /** Their folder says whose they are, so they stay someone's without a grant, whatever becomes of the role. */
  noteOwnChats(chats: ReadonlyMap<string, ReadonlySet<string>>): void {
    this.ownChats = chats
    this.openTo.clear()
  }

  /** Whether this is somebody's chat without a project, which nobody else can be given. */
  isOwnChat(projectId: string): boolean {
    return [...this.ownChats.values()].some((chats) => chats.has(projectId))
  }

  /** Everyone who may work in a project now: the owner, admins, and the members who were granted it. */
  activeUserIdsFor(projectId: string): string[] {
    return [...this.users.values()]
      .filter(
        ({ id, role, status }) =>
          status === 'active' &&
          (role !== 'member' || this.projectsOf(id).has(projectId) || projectId === ownChatsOf(id))
      )
      .map(({ id }) => id)
  }

  /** Adds projects a person just created, before the next full reload. */
  noteProjects(userId: string, projectIds: readonly string[]): void {
    this.projects.set(userId, new Set([...(this.projects.get(userId) ?? []), ...projectIds]))
    this.openTo.clear()
  }

  noteTerminalOwner(
    handle: string,
    userId: string,
    started: Pick<StartedTerminal, 'replace' | 'leafId' | 'projectId'> = {}
  ): StartedTerminal {
    return this.terminals.note({ ...started, handle, userId })
  }

  /** The starts that the team's file may not have yet. */
  unsavedStarts(): StartedTerminal[] {
    return this.terminals.unsavedStarts()
  }

  /** Who started a terminal; undefined for one nobody recorded. */
  terminalOwner(handle: string): TeamDirectoryUser | undefined {
    const userId = this.terminals.ownerOf(handle)
    return userId === undefined ? undefined : this.users.get(userId)
  }

  /** The terminal a pane has, or had before the server started again; undefined when nobody recorded it. */
  terminalInPane(leafId: string): string | undefined {
    return this.terminals.inPane(leafId)
  }

  /** Whether a pane was another person's before the one who has it now. */
  wasAnothersPane(leafId: string): boolean {
    const terminal = this.terminals.inPane(leafId)
    return terminal !== undefined && this.terminals.placeOf(terminal).wasAnothers === true
  }

  /** The pane a terminal was started in. */
  paneOf(handle: string): string | undefined {
    return this.terminals.placeOf(handle).leafId ?? undefined
  }

  /** What a person may do with a terminal: theirs, granted, or nothing (unknown terminals included).
   *  A member's grant counts only while they have the terminal's project. */
  terminalAccess(userId: string, handle: string): 'owner' | 'view' | 'control' | null {
    if (this.terminals.ownerOf(handle) === userId) {
      return 'owner'
    }
    const granted = this.terminals.granted(userId, handle)
    if (!granted) {
      return null
    }
    const project = this.projectOfTerminal(handle) ?? this.terminals.placeOf(handle).projectId
    const lost =
      typeof project === 'string' &&
      this.users.get(userId)?.role === 'member' &&
      !this.projectsOf(userId).has(project)
    return lost ? null : granted
  }

  owner(): TeamDirectoryUser | undefined {
    return [...this.users.values()].find((user) => user.role === 'owner')
  }

  /** The device a sign-in linked, among the ids that decide a device. */
  linkedDeviceId(deviceIds: readonly (string | undefined)[]): string | null {
    return deviceIds.find((deviceId) => deviceId && this.links.has(deviceId)) ?? null
  }

  /** The first id with a link decides: the device itself, then the row it forked from, then its parent. */
  principalFor(deviceIds: readonly (string | undefined)[]): TeamDevicePrincipal {
    if (!this.loaded) {
      return { kind: 'unknown' }
    }
    for (const deviceId of deviceIds) {
      const link = deviceId ? this.links.get(deviceId) : undefined
      if (!link) {
        continue
      }
      const user = this.users.get(link.userId)
      if (!user) {
        return { kind: 'unknown' }
      }
      return {
        kind: 'member',
        userId: user.id,
        role: user.role,
        // Suspending someone also ends their devices, so the account's own state comes first.
        status: user.status === 'active' && link.revokedAt !== null ? 'signed-out' : user.status
      }
    }
    return { kind: 'owner-pairing' }
  }
}

function directoryUser(user: TeamUser): TeamDirectoryUser {
  const { id, role, status, email, displayName, gitName, gitEmail } = user
  return { id, role, status, email, displayName, gitName, gitEmail }
}

let directory: TeamDirectory | null = null
let expected: PromiseWithResolvers<void> | undefined

/** Present only while team mode runs; stock Orca never creates it. */
export function activeTeamDirectory(): TeamDirectory | null {
  return directory
}

export function setActiveTeamDirectory(next: TeamDirectory | null): void {
  directory = next
  expected?.resolve()
  expected = undefined
}

/** From a server that will run in team mode, before it brings back what its last stop cut off. */
export function expectTeamDirectory(): void {
  expected ??= Promise.withResolvers()
}

/** Whether this server runs in team mode and doesn't know its people yet. */
export const isTeamLoading = (): boolean =>
  expected !== undefined || (directory !== null && !directory.isLoaded)

/** The same as `activeTeamDirectory`, once a server that is still starting has it and it is loaded. */
export async function loadedTeamDirectory(): Promise<TeamDirectory | null> {
  await expected?.promise
  await directory?.ready
  return directory
}
