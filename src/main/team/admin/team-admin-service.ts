// Orca Team: what admins do to members, invites, roles and settings. Every change is audited, reaches
// open connections at once, and cuts a removed or reset person's devices off.
import type { TeamPermission } from '../store/team-permissions'
import type { TeamStoreRemote } from '../store/team-store-ops'
import type {
  TeamAuthSession,
  TeamInvite,
  TeamProjectAccess,
  TeamProjectAccessLevel,
  TeamRole,
  TeamUser
} from '../store/team-store-types'
import type { PairingDeviceSummary } from '../../../shared/remote-runtime/pairing/pairing-device-admin-contract'
import { createTeamToken, hashTeamToken } from '../auth/team-secrets'

import { TEAM_INVITE_MAX_HOURS } from '../../../shared/rpc-contract/team/team-admin-params'

export class TeamAdminError extends Error {
  constructor(
    readonly code: 'forbidden' | 'invalid_argument' | 'not_found',
    message: string
  ) {
    super(message)
    this.name = 'TeamAdminError'
  }
}

export type TeamDeviceView = {
  deviceId: string
  name: string
  /** Null for a device paired the old way (`orca pair`), which acts as the owner. */
  userId: string | null
  pairedAt: number | null
  lastSeenAt: number | null
  revokedAt: number | null
}

export type TeamAdminDeps = {
  store: TeamStoreRemote
  /** Orca's own list of paired devices (names, last seen). */
  listPairedDevices: () => PairingDeviceSummary[]
  /** Revokes Orca's own pairing row for a device, which also closes its open connections. */
  revokeDevice: (deviceId: string) => void
  reloadDirectory: () => void
  publicAddress: string | null
  now?: () => number
}

export type TeamInviteLink = { invite: TeamInvite; token: string; url: string | null }

export class TeamAdminService {
  private readonly now: () => number

  constructor(private readonly deps: TeamAdminDeps) {
    this.now = deps.now ?? Date.now
  }

  async me(actor: TeamUser): Promise<{ user: TeamUser; permissions: TeamPermission[] }> {
    return { user: actor, permissions: await this.deps.store.permissionsForRole(actor.role) }
  }

  async listMembers(actor: TeamUser): Promise<TeamUser[]> {
    await this.require(actor, 'members.manage')
    return this.deps.store.listUsers(true)
  }

  async createInvite(
    actor: TeamUser,
    input: { role: Exclude<TeamRole, 'owner'>; email?: string | null; expiresInHours: number }
  ): Promise<TeamInviteLink> {
    await this.require(actor, 'members.invite')
    if (input.role === 'admin') {
      await this.require(actor, 'members.roles.manage')
    }
    if (!(input.expiresInHours > 0 && input.expiresInHours <= TEAM_INVITE_MAX_HOURS)) {
      throw new TeamAdminError(
        'invalid_argument',
        `Invites last 1 to ${TEAM_INVITE_MAX_HOURS} hours.`
      )
    }
    const token = createTeamToken()
    const invite = await this.deps.store.createInvite({
      tokenHash: hashTeamToken(token),
      role: input.role,
      createdBy: actor.id,
      expiresAt: this.now() + input.expiresInHours * 3_600_000,
      email: input.email ?? null
    })
    await this.audit(actor, 'members.invite.created', 'invite', invite.id, { role: input.role })
    return { invite, token, url: this.joinUrl(token) }
  }

  async listInvites(actor: TeamUser, includeClosed: boolean): Promise<TeamInvite[]> {
    await this.require(actor, 'members.invite')
    return this.deps.store.listInvites(includeClosed)
  }

  async revokeInvite(actor: TeamUser, inviteId: string): Promise<void> {
    await this.require(actor, 'members.invite')
    await this.deps.store.revokeInvite(inviteId)
    await this.audit(actor, 'members.invite.revoked', 'invite', inviteId)
  }

  async setRole(
    actor: TeamUser,
    userId: string,
    role: Exclude<TeamRole, 'owner'>
  ): Promise<TeamUser> {
    await this.require(actor, 'members.roles.manage')
    const target = await this.target(actor, userId)
    const updated = await this.deps.store.setUserRole(target.id, role)
    await this.audit(actor, 'members.role.changed', 'user', target.id, {
      from: target.role,
      to: role
    })
    this.deps.reloadDirectory()
    return updated
  }

  async setStatus(
    actor: TeamUser,
    userId: string,
    status: 'active' | 'suspended' | 'removed'
  ): Promise<TeamUser> {
    await this.require(actor, 'members.manage')
    const target = await this.target(actor, userId)
    const devices = status === 'active' ? [] : await this.liveDeviceIds(target.id)
    const updated = await this.deps.store.setUserStatus(target.id, status, actor.id)
    if (status === 'removed') {
      devices.forEach((deviceId) => this.deps.revokeDevice(deviceId))
    }
    await this.audit(
      actor,
      `members.${status === 'active' ? 'reactivated' : status}`,
      'user',
      target.id
    )
    this.deps.reloadDirectory()
    return updated
  }

  /** Ends every session and device, clears the password, and returns a link to set a new one. */
  async resetAccess(actor: TeamUser, userId: string, expiresInHours = 24): Promise<TeamInviteLink> {
    await this.require(actor, 'members.manage')
    const target = await this.target(actor, userId)
    if (target.role === 'owner') {
      throw new TeamAdminError('forbidden', "The owner's access is reset from the server itself.")
    }
    const devices = await this.liveDeviceIds(target.id)
    await this.deps.store.resetUserAccess(target.id, actor.id)
    devices.forEach((deviceId) => this.deps.revokeDevice(deviceId))
    this.deps.reloadDirectory()
    const token = createTeamToken()
    const invite = await this.deps.store.createInvite({
      tokenHash: hashTeamToken(token),
      role: target.role,
      createdBy: actor.id,
      expiresAt: this.now() + expiresInHours * 3_600_000,
      email: target.email
    })
    await this.audit(actor, 'members.access.reset', 'user', target.id)
    return { invite, token, url: this.joinUrl(token) }
  }

  /** Admins see every device; everyone else sees their own. */
  async listDevices(actor: TeamUser): Promise<TeamDeviceView[]> {
    const all = await this.can(actor, 'devices.manage')
    const links = await this.deps.store.listDevices(all ? null : actor.id)
    const paired = new Map(this.deps.listPairedDevices().map((device) => [device.deviceId, device]))
    const views: TeamDeviceView[] = links.map((link) => ({
      deviceId: link.deviceId,
      name: paired.get(link.deviceId)?.name ?? link.label ?? link.deviceId,
      userId: link.userId,
      pairedAt: paired.get(link.deviceId)?.pairedAt ?? link.linkedAt,
      lastSeenAt: paired.get(link.deviceId)?.lastSeenAt ?? null,
      revokedAt: link.revokedAt
    }))
    if (all) {
      const linked = new Set(links.map((link) => link.deviceId))
      for (const device of paired.values()) {
        if (!linked.has(device.deviceId) && device.scope === 'runtime') {
          views.push({ ...device, userId: null, revokedAt: null })
        }
      }
    }
    return views
  }

  async revokeDevice(actor: TeamUser, deviceId: string): Promise<void> {
    const link = (await this.deps.store.listDevices(null)).find(
      (entry) => entry.deviceId === deviceId
    )
    const own = link?.userId === actor.id
    // Old-style pairings act as the owner, so only the owner removes them.
    const allowed = link ? own || (await this.can(actor, 'devices.manage')) : actor.role === 'owner'
    if (!allowed) {
      throw new TeamAdminError('forbidden', 'You do not have permission to do that.')
    }
    this.deps.revokeDevice(deviceId)
    if (link) {
      await this.deps.store.revokeDevice(deviceId)
    }
    await this.audit(actor, 'devices.revoked', 'device', deviceId)
    this.deps.reloadDirectory()
  }

  /** Admins see every sign-in session; everyone else sees their own. */
  async listSessions(actor: TeamUser): Promise<TeamAuthSession[]> {
    const all = await this.can(actor, 'sessions.manage')
    return this.deps.store.listSessions(all ? null : actor.id)
  }

  /** Ends a sign-in session and revokes the device it paired. */
  async revokeSession(actor: TeamUser, sessionId: string): Promise<void> {
    const session = (await this.deps.store.listSessions(null, true)).find(
      (entry) => entry.id === sessionId
    )
    if (!session) {
      throw new TeamAdminError('not_found', 'No such session.')
    }
    if (session.userId !== actor.id && !(await this.can(actor, 'sessions.manage'))) {
      throw new TeamAdminError('forbidden', 'You do not have permission to do that.')
    }
    await this.deps.store.revokeSession(session.id, actor.id, 'revoked by admin')
    if (session.deviceId) {
      this.deps.revokeDevice(session.deviceId)
      await this.deps.store.revokeDevice(session.deviceId)
    }
    await this.audit(actor, 'sessions.revoked', 'session', session.id)
    this.deps.reloadDirectory()
  }

  async listProjectAccess(actor: TeamUser, userId?: string): Promise<TeamProjectAccess[]> {
    if (userId !== actor.id) {
      await this.require(actor, 'access.projects.manage')
    }
    return this.deps.store.listProjectAccess(userId ? { userId } : {})
  }

  async grantProject(
    actor: TeamUser,
    input: { userId: string; projectId: string; level: TeamProjectAccessLevel }
  ): Promise<TeamProjectAccess> {
    await this.require(actor, 'access.projects.manage')
    const grant = await this.deps.store.grantProjectAccess({ ...input, grantedBy: actor.id })
    await this.audit(actor, 'access.project.granted', 'user', input.userId, {
      projectId: input.projectId,
      level: input.level
    })
    this.deps.reloadDirectory()
    return grant
  }

  async revokeProject(actor: TeamUser, userId: string, projectId: string): Promise<void> {
    await this.require(actor, 'access.projects.manage')
    await this.deps.store.revokeProjectAccess(userId, projectId)
    await this.audit(actor, 'access.project.revoked', 'user', userId, { projectId })
    this.deps.reloadDirectory()
  }

  async getSettings(actor: TeamUser): Promise<Record<string, unknown>> {
    await this.require(actor, 'team.settings.manage')
    const settings = await this.deps.store.listSettings()
    return Object.fromEntries(settings.map((setting) => [setting.key, setting.value]))
  }

  async setSetting(actor: TeamUser, key: string, value: unknown): Promise<void> {
    await this.require(actor, 'team.settings.manage')
    await this.deps.store.setSetting(key, value, actor.id)
    await this.audit(actor, 'team.settings.changed', 'setting', key)
  }

  private async can(actor: TeamUser, permission: TeamPermission): Promise<boolean> {
    return actor.status === 'active' && this.deps.store.userHasPermission(actor.id, permission)
  }

  private async require(actor: TeamUser, permission: TeamPermission): Promise<void> {
    if (!(await this.can(actor, permission))) {
      throw new TeamAdminError('forbidden', 'You do not have permission to do that.')
    }
  }

  /** Admins act on members and other admins, never on the owner or (for status) themselves. */
  private async target(actor: TeamUser, userId: string): Promise<TeamUser> {
    const target = await this.deps.store.getUser(userId)
    if (!target) {
      throw new TeamAdminError('not_found', 'No such member.')
    }
    if (target.role === 'owner' || target.id === actor.id) {
      throw new TeamAdminError('forbidden', "You can't change the owner or your own access here.")
    }
    return target
  }

  private async liveDeviceIds(userId: string): Promise<string[]> {
    const links = await this.deps.store.listDevices(userId)
    return links.filter((link) => link.revokedAt === null).map((link) => link.deviceId)
  }

  private joinUrl(token: string): string | null {
    if (!this.deps.publicAddress) {
      return null
    }
    const url = new URL('/team/join', this.deps.publicAddress)
    // In the fragment, so the token stays out of server and proxy logs.
    url.hash = `invite=${encodeURIComponent(token)}`
    return url.toString()
  }

  private async audit(
    actor: TeamUser,
    action: string,
    targetType: string,
    targetId: string,
    detail?: unknown
  ): Promise<void> {
    await this.deps.store.appendAudit({
      actorUserId: actor.id,
      action,
      targetType,
      targetId,
      detail
    })
  }
}
