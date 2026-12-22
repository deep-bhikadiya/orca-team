import type { Translate } from '@/i18n/use-translate'
import type { TeamRoleChoice } from '../../../../../shared/team/team-role-permissions'

export function teamPermissionLabel(permission: TeamRoleChoice, t: Translate): string {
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

export function teamPermissionHint(permission: TeamRoleChoice, t: Translate): string | null {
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
