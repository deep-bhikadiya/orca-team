// Orca Team: permission names and each built-in role's defaults. Stored per role in the team store, so
// an admin can change a role's grants without a schema change.
import type { TeamRole } from './team-store-types'

export const TEAM_PERMISSIONS = [
  'team.settings.manage',
  'team.audit.read',
  'members.invite',
  'members.manage',
  'members.roles.manage',
  'devices.manage',
  'sessions.manage',
  'access.projects.manage',
  'access.sessions.manage',
  'projects.use',
  'agents.use',
  'terminals.use'
] as const

export type TeamPermission = (typeof TEAM_PERMISSIONS)[number]

const MEMBER_DEFAULTS: readonly TeamPermission[] = ['projects.use', 'agents.use', 'terminals.use']

export const DEFAULT_ROLE_PERMISSIONS: Readonly<Record<TeamRole, readonly TeamPermission[]>> = {
  owner: TEAM_PERMISSIONS,
  admin: TEAM_PERMISSIONS,
  member: MEMBER_DEFAULTS
}

export function isTeamPermission(value: string): value is TeamPermission {
  return TEAM_PERMISSIONS.some((entry) => entry === value)
}
