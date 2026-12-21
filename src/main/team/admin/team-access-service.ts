// Orca Team: who may work in which project, and who may watch or drive someone else's session.
import type { TeamStoreRemote } from '../store/team-store-ops'
import type {
  TeamProjectAccess,
  TeamProjectAccessLevel,
  TeamSessionAccess,
  TeamSessionAccessLevel,
  TeamUser
} from '../store/team-store-types'
import type { TeamPermission } from '../store/team-permissions'
import { TeamAdminError } from './team-admin-service'

export class TeamAccessService {
  constructor(private readonly deps: { store: TeamStoreRemote; reloadDirectory: () => void }) {}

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

  /** Lets a person watch (`view`) or drive (`control`) another person's terminal session. */
  async grantSessionAccess(
    actor: TeamUser,
    input: { userId: string; terminal: string; level: TeamSessionAccessLevel }
  ): Promise<TeamSessionAccess> {
    await this.require(actor, 'access.sessions.manage')
    const grant = await this.deps.store.grantSessionAccess({
      userId: input.userId,
      agentSessionId: input.terminal,
      level: input.level,
      grantedBy: actor.id
    })
    await this.audit(actor, 'access.session.granted', 'user', input.userId, {
      terminal: input.terminal,
      level: input.level
    })
    this.deps.reloadDirectory()
    return grant
  }

  async revokeSessionAccess(actor: TeamUser, userId: string, terminal: string): Promise<void> {
    await this.require(actor, 'access.sessions.manage')
    await this.deps.store.revokeSessionAccess(userId, terminal)
    await this.audit(actor, 'access.session.revoked', 'user', userId, { terminal })
    this.deps.reloadDirectory()
  }

  async listSessionAccess(actor: TeamUser): Promise<TeamSessionAccess[]> {
    await this.require(actor, 'access.sessions.manage')
    return this.deps.store.listSessionAccess()
  }

  private async require(actor: TeamUser, permission: TeamPermission): Promise<void> {
    if (
      actor.status !== 'active' ||
      !(await this.deps.store.userHasPermission(actor.id, permission))
    ) {
      throw new TeamAdminError('forbidden', 'You do not have permission to do that.')
    }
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
