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
import type { TeamTerminalStart } from '../store/team-store-terminals'
import { isTerminalHandle } from '../../../shared/terminal/terminal-handle-prefix'
import { activeTeamDirectory } from '../authz/team-directory'
import { TeamAdminError } from './team-admin-service'

/** Whose a bot is decides who may use it: a grant of its home would open nothing. */
const isBotHome = (projectId: string): boolean =>
  activeTeamDirectory()?.isBotHome(projectId) === true

export class TeamAccessService {
  constructor(
    private readonly deps: {
      store: TeamStoreRemote
      reloadDirectory: () => void
      noteProjects: (userId: string, projectIds: readonly string[]) => void
      unsavedStarts: () => TeamTerminalStart[]
      /** Somebody's chat without a project. */
      isOwnChat: (projectId: string) => boolean
    }
  ) {}

  async listProjectAccess(actor: TeamUser, userId?: string): Promise<TeamProjectAccess[]> {
    if (userId !== actor.id) {
      await this.require(actor, 'access.projects.manage')
    }
    const grants = await this.deps.store.listProjectAccess(userId ? { userId } : {})
    return grants.filter(({ projectId }) => !isBotHome(projectId))
  }

  async grantProject(
    actor: TeamUser,
    input: { userId: string; projectId: string; level: TeamProjectAccessLevel }
  ): Promise<TeamProjectAccess> {
    await this.require(actor, 'access.projects.manage')
    if (isBotHome(input.projectId)) {
      throw new TeamAdminError(
        'invalid_argument',
        "A bot belongs to one person and can't be shared with others."
      )
    }
    this.refuseOwnChat(input.projectId)
    const grant = await this.deps.store.grantProjectAccess({ ...input, grantedBy: actor.id })
    await this.audit(actor, 'access.project.granted', 'user', input.userId, {
      projectId: input.projectId,
      level: input.level
    })
    this.deps.reloadDirectory()
    return grant
  }

  /** Gives a person the projects they just created; the caller has checked that they are new. */
  async grantCreatedProjects(userId: string, projectIds: readonly string[]): Promise<void> {
    for (const projectId of projectIds) {
      await this.deps.store.grantProjectAccess({
        userId,
        projectId,
        level: 'use',
        grantedBy: userId
      })
      await this.deps.store.appendAudit({
        actorUserId: userId,
        action: 'access.project.created',
        targetType: 'user',
        targetId: userId,
        detail: { projectId }
      })
    }
    // Noted at once, so the answer to this call isn't cut off by an access-change reconnect.
    this.deps.noteProjects(userId, projectIds)
    // A reload already under way may have read the store before the grant.
    this.deps.reloadDirectory()
  }

  async revokeProject(actor: TeamUser, userId: string, projectId: string): Promise<void> {
    await this.require(actor, 'access.projects.manage')
    this.refuseOwnChat(projectId)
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
    if (!isTerminalHandle(input.terminal)) {
      throw new TeamAdminError(
        'invalid_argument',
        'Only terminals are shared. Everyone with the project can already use its chats.'
      )
    }
    await this.writeStarts()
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
    await this.writeStarts()
    await this.deps.store.revokeSessionAccess(userId, terminal)
    await this.audit(actor, 'access.session.revoked', 'user', userId, { terminal })
    this.deps.reloadDirectory()
  }

  async listSessionAccess(actor: TeamUser): Promise<TeamSessionAccess[]> {
    await this.require(actor, 'access.sessions.manage')
    await this.writeStarts()
    return this.deps.store.listSessionAccess()
  }

  /** A terminal that started again takes its pane's shares along when it is written down. While that has yet to
   *  succeed, it goes first: until then the file doesn't show them, and afterwards it would undo a change. */
  private async writeStarts(): Promise<void> {
    for (const { handle } of this.deps.unsavedStarts()) {
      // Its pane may have got a later one since the last write, which it must not come back over.
      const start = this.deps.unsavedStarts().find((terminal) => terminal.handle === handle)
      if (start) {
        await this.deps.store.recordTerminalOwner(start)
      }
    }
  }

  /** Its agent can read what the person's other chats without a project left behind. */
  private refuseOwnChat(projectId: string): void {
    if (this.deps.isOwnChat(projectId)) {
      throw new TeamAdminError(
        'forbidden',
        'A chat without a project is only for the person who started it, the owner and admins. To share one, start it in a project.'
      )
    }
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
