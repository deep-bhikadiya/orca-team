// Orca Team: names of roles and of what each may do, for the desktop's and the phone's team pages.
import type { TeamRole } from '../team-records'
import type { TeamRoleChoice } from '../team-role-permissions'

/** Each app's own translator, which looks the key up in its own texts. */
export type TeamTranslate = (
  key: string,
  fallback: string,
  values?: Record<string, string>
) => string

export function teamRoleLabel(role: TeamRole, t: TeamTranslate): string {
  if (role === 'owner') {
    return t('settings.team.role.owner', 'Owner')
  }
  return role === 'admin'
    ? t('settings.team.role.admin', 'Admin')
    : t('settings.team.role.member', 'Member')
}

export function teamPermissionLabel(permission: TeamRoleChoice, t: TeamTranslate): string {
  switch (permission) {
    case 'members.invite':
      return t('settings.team.roles.invite', 'Invite people')
    case 'members.manage':
      return t('settings.team.roles.people', 'Suspend, remove and reset people')
    case 'members.roles.manage':
      return t('settings.team.roles.roles', 'Change roles')
    case 'access.projects.manage':
      return t('settings.team.roles.projects', "Choose members' projects")
    case 'access.sessions.manage':
      return t('settings.team.roles.sessions', "Share someone's terminal with a member")
    case 'devices.manage':
      return t('settings.team.roles.devices', "See and disconnect everyone's devices")
    case 'team.audit.read':
      return t('settings.team.roles.activity', 'Read the activity log')
  }
}

export function teamPermissionHint(permission: TeamRoleChoice, t: TeamTranslate): string | null {
  switch (permission) {
    case 'members.invite':
      return t(
        'settings.team.roles.inviteHint',
        'As members. Inviting an admin also needs “Change roles”.'
      )
    case 'members.roles.manage':
      return t('settings.team.roles.rolesHint', 'Make someone an admin, or a member again.')
    case 'devices.manage':
      return t('settings.team.roles.devicesHint', "Except the owner's.")
    case 'access.projects.manage':
    case 'access.sessions.manage':
    case 'members.manage':
    case 'team.audit.read':
      return null
  }
}
