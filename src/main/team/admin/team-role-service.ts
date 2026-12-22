// Orca Team: the owner's choice of what admins and members may do.
import {
  TEAM_ROLE_CHOICES,
  type TeamRoleChoice,
  type TeamRoleChoices
} from '../../../shared/team/team-role-permissions'
import type { TeamPermission } from '../store/team-permissions'
import type { TeamStoreRemote } from '../store/team-store-ops'
import type { TeamUser } from '../store/team-store-types'
import { TeamAdminError } from './team-admin-service'

type ChangeableRole = keyof TeamRoleChoices

/** A device and the sign-in that made it end together, so one choice covers both. */
const COVERS: Partial<Record<TeamRoleChoice, readonly TeamPermission[]>> = {
  'devices.manage': ['devices.manage', 'sessions.manage']
}

export class TeamRoleService {
  constructor(private readonly deps: { store: TeamStoreRemote; reloadDirectory: () => void }) {}

  async get(actor: TeamUser): Promise<TeamRoleChoices> {
    this.requireOwner(actor)
    const [admin, member] = await Promise.all([this.chosen('admin'), this.chosen('member')])
    return { admin, member }
  }

  async set(
    actor: TeamUser,
    change: { role: ChangeableRole; permission: TeamRoleChoice; allowed: boolean }
  ): Promise<TeamRoleChoices> {
    this.requireOwner(actor)
    const { role, permission, allowed } = change
    if (!TEAM_ROLE_CHOICES[role]?.includes(permission)) {
      throw new TeamAdminError('invalid_argument', `The ${role} role can't be given that.`)
    }
    await this.deps.store.changeRolePermissions(role, COVERS[permission] ?? [permission], allowed)
    await this.deps.store.appendAudit({
      actorUserId: actor.id,
      action: 'roles.permission.changed',
      targetType: 'role',
      targetId: role,
      detail: { role, permission, allowed }
    })
    this.deps.reloadDirectory()
    return this.get(actor)
  }

  private async chosen(role: ChangeableRole): Promise<TeamRoleChoice[]> {
    const held = await this.deps.store.permissionsForRole(role)
    return TEAM_ROLE_CHOICES[role].filter((permission) => held.includes(permission))
  }

  private requireOwner(actor: TeamUser): void {
    if (actor.role !== 'owner' || actor.status !== 'active') {
      throw new TeamAdminError('forbidden', 'Only the owner can change what each role may do.')
    }
  }
}
