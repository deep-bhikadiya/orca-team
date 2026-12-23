// Orca Team: who each paired device belongs to, kept in memory so RPC admission can check it on every
// call without waiting on the store. Devices with no link were paired by the owner (`orca pair`).
import type { TeamAccessEnded } from '../../../shared/team/team-access'
import type {
  TeamDeviceLink,
  TeamProjectAccess,
  TeamRole,
  TeamUser
} from '../store/team-store-types'

export type TeamDevicePrincipal =
  | { kind: 'owner-pairing' }
  | { kind: 'member'; userId: string; role: TeamRole; status: 'active' | TeamAccessEnded }
  /** Team mode is on but the directory has not loaded yet: refuse rather than guess. */
  | { kind: 'unknown' }

type TerminalGrant = { userId: string; agentSessionId: string; level: 'view' | 'control' }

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
  private readonly terminalOwners = new Map<string, string>()
  /** `${userId}\n${handle}` → the access an admin granted to someone else's terminal. */
  private readonly terminalGrants = new Map<string, 'view' | 'control'>()

  private rolePermissions: RolePermissions = {}

  /** `projectOfTerminal`: undefined for a terminal outside any project, and for one that is gone. */
  constructor(
    private readonly projectOfTerminal: (handle: string) => string | undefined = () => undefined
  ) {}

  /** Takes the store's current state and names the known people whose access it changed. */
  replace(
    users: readonly TeamUser[],
    links: readonly TeamDeviceLink[],
    projectAccess: readonly Pick<TeamProjectAccess, 'userId' | 'projectId'>[] = [],
    terminals: {
      owners?: readonly { handle: string; userId: string }[]
      grants?: readonly TerminalGrant[]
    } = {},
    rolePermissions: RolePermissions = {}
  ): string[] {
    const before = new Map([...this.users.keys()].map((id) => [id, this.accessOf(id)]))
    this.rolePermissions = rolePermissions
    this.users.clear()
    this.links.clear()
    this.projects.clear()
    this.terminalOwners.clear()
    this.terminalGrants.clear()
    for (const owner of terminals.owners ?? []) {
      this.terminalOwners.set(owner.handle, owner.userId)
    }
    for (const grant of terminals.grants ?? []) {
      this.terminalGrants.set(`${grant.userId}\n${grant.agentSessionId}`, grant.level)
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
    const grants = [...this.terminalGrants]
      .filter(([key]) => key.startsWith(`${userId}\n`))
      .map(([key, level]) => `${key} ${level}`)
    return JSON.stringify([
      user?.role,
      user?.status,
      user && this.rolePermissions[user.role]?.toSorted(),
      [...this.projectsOf(userId)].toSorted(),
      grants.toSorted()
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

  /** The projects (repo ids, or `folder:<id>`) a member was granted. */
  projectsOf(userId: string): ReadonlySet<string> {
    return this.projects.get(userId) ?? new Set()
  }

  /** Everyone who may work in a project now: the owner, admins, and the members who were granted it. */
  activeUserIdsFor(projectId: string): string[] {
    return [...this.users.values()]
      .filter(
        ({ id, role, status }) =>
          status === 'active' && (role !== 'member' || this.projectsOf(id).has(projectId))
      )
      .map(({ id }) => id)
  }

  /** Adds projects a person just created, before the next full reload. */
  noteProjects(userId: string, projectIds: readonly string[]): void {
    this.projects.set(userId, new Set([...this.projectsOf(userId), ...projectIds]))
  }

  noteTerminalOwner(handle: string, userId: string, replace = false): void {
    if (replace || !this.terminalOwners.has(handle)) {
      this.terminalOwners.set(handle, userId)
    }
  }

  /** Who started a terminal; undefined for one nobody recorded. */
  terminalOwner(handle: string): TeamDirectoryUser | undefined {
    const userId = this.terminalOwners.get(handle)
    return userId === undefined ? undefined : this.users.get(userId)
  }

  /** What a person may do with a terminal: theirs, granted, or nothing (unknown terminals included).
   *  A member's grant counts only while they have the terminal's project. */
  terminalAccess(userId: string, handle: string): 'owner' | 'view' | 'control' | null {
    if (this.terminalOwners.get(handle) === userId) {
      return 'owner'
    }
    const granted = this.terminalGrants.get(`${userId}\n${handle}`)
    if (!granted) {
      return null
    }
    const project = this.projectOfTerminal(handle)
    const lost =
      project !== undefined &&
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

/** Present only while team mode runs; stock Orca never creates it. */
export function activeTeamDirectory(): TeamDirectory | null {
  return directory
}

export function setActiveTeamDirectory(next: TeamDirectory | null): void {
  directory = next
}
