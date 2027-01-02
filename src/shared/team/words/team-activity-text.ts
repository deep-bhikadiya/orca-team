// Orca Team: one plain sentence for each kind of entry in the activity log.
import type { TeamActivityEntry } from '../team-records'
import {
  nativeChatSessionChoiceLabel,
  sayNativeChatSessionOptionEnglish
} from '../../native-chat/input/session-options/native-chat-session-option-labels'
import { TEAM_ADMIN_CHOICES } from '../team-role-permissions'
import { standardSpeedName } from './team-agent-limit-words'
import { teamPermissionLabel, type TeamTranslate } from './team-role-labels'

/** An agent can list hundreds of models. */
const LISTED_MODELS = 12

const levelName = (level: string): string =>
  nativeChatSessionChoiceLabel(
    { value: level, label: level },
    sayNativeChatSessionOptionEnglish,
    'effort'
  )

function permissionName(permission: unknown, t: TeamTranslate): string {
  const known = TEAM_ADMIN_CHOICES.find((choice) => choice === permission)
  return known ? teamPermissionLabel(known, t) : String(permission)
}

export function teamActivityText(
  entry: TeamActivityEntry,
  projects: ReadonlyMap<string, string>,
  t: TeamTranslate
): string {
  const { detail } = entry
  const names = {
    actor: entry.actor?.name ?? t('settings.team.activity.nobody', 'The server'),
    target: entry.target?.name ?? t('settings.team.activity.someone', 'someone'),
    project:
      projects.get(String(detail.projectId)) ?? t('settings.team.activity.aProject', 'a project'),
    login: String(detail.login ?? ''),
    repository: String(detail.repository ?? ''),
    what: String(detail.what ?? ''),
    port: String(detail.port ?? ''),
    action: entry.action
  }
  switch (entry.action) {
    case 'auth.sign_in':
      return t('settings.team.activity.signIn', '{{actor}} signed in', names)
    case 'auth.sign_out':
      return t('settings.team.activity.signOut', '{{actor}} logged out', names)
    case 'auth.sign_in.failed':
      return t('settings.team.activity.signInFailed', 'A sign-in as {{actor}} failed', names)
    case 'team.owner.created':
      return t('settings.team.activity.ownerCreated', '{{actor}} set up this server', names)
    case 'team.owner.password_reset':
      return t(
        'settings.team.activity.ownerReset',
        'The password of {{actor}} was reset on the server',
        names
      )
    case 'account.password.changed':
      return t('settings.team.activity.password', '{{actor}} changed their password', names)
    case 'account.password.refused':
      return t(
        'settings.team.activity.passwordRefused',
        '{{actor}} could not change their password: the current one was wrong',
        names
      )
    case 'members.invite.created':
      return detail.role === 'admin'
        ? t(
            'settings.team.activity.invitedAdmin',
            '{{actor}} invited {{target}} as an admin',
            names
          )
        : t(
            'settings.team.activity.invitedMember',
            '{{actor}} invited {{target}} as a member',
            names
          )
    case 'members.invite.revoked':
      return t(
        'settings.team.activity.inviteWithdrawn',
        '{{actor}} withdrew the invite for {{target}}',
        names
      )
    case 'members.invite.redeemed':
      return t(
        'settings.team.activity.inviteUsed',
        '{{actor}} used an invite link and chose a password',
        names
      )
    case 'members.role.changed':
      return detail.to === 'admin'
        ? t('settings.team.activity.madeAdmin', '{{actor}} made {{target}} an admin', names)
        : t('settings.team.activity.madeMember', '{{actor}} made {{target}} a member', names)
    case 'members.suspended':
      return t('settings.team.activity.suspended', '{{actor}} suspended {{target}}', names)
    case 'members.reactivated':
      return t('settings.team.activity.reactivated', '{{actor}} reactivated {{target}}', names)
    case 'members.removed':
      return t('settings.team.activity.removed', '{{actor}} removed {{target}}', names)
    case 'members.access.reset':
      return t('settings.team.activity.reset', '{{actor}} reset access for {{target}}', names)
    case 'devices.revoked':
    case 'sessions.revoked':
      if (!entry.target) {
        return t(
          'settings.team.activity.pairingEnded',
          '{{actor}} disconnected a paired device',
          names
        )
      }
      return entry.target.id === entry.actor?.id
        ? t(
            'settings.team.activity.ownDeviceEnded',
            '{{actor}} disconnected one of their own devices',
            names
          )
        : t(
            'settings.team.activity.deviceEnded',
            '{{actor}} disconnected a device of {{target}}',
            names
          )
    case 'team.settings.changed':
      return t('settings.team.activity.setting', '{{actor}} changed a team setting', names)
    case 'access.project.granted':
      return t(
        'settings.team.activity.projectGiven',
        '{{actor}} gave {{target}} access to {{project}}',
        names
      )
    case 'access.project.revoked':
      return t(
        'settings.team.activity.projectTaken',
        '{{actor}} removed {{target}} from {{project}}',
        names
      )
    case 'access.project.created':
      return t('settings.team.activity.projectAdded', '{{actor}} added {{project}}', names)
    case 'project.github.linked':
      return t(
        'settings.team.activity.repositoryLinked',
        '{{actor}} linked {{repository}} to {{project}}',
        names
      )
    case 'project.github.unlinked':
      return t(
        'settings.team.activity.repositoryUnlinked',
        '{{actor}} unlinked {{repository}} from {{project}}',
        names
      )
    case 'project.github.pushed':
      return t(
        'settings.team.activity.repositoryPushed',
        '{{actor}} pushed to {{repository}} from {{project}}',
        names
      )
    case 'project.github.changed':
      return t(
        'settings.team.activity.repositoryChanged',
        '{{actor}} changed {{repository}} on GitHub from {{project}}: {{what}}',
        names
      )
    case 'chat.approved':
      return t(
        'settings.team.activity.chatApproved',
        '{{actor}} approved what an agent asked for in a chat of {{project}}',
        names
      )
    case 'chat.deleted':
      return t(
        'settings.team.activity.chatDeleted',
        '{{actor}} deleted a chat of {{project}}',
        names
      )
    case 'access.session.granted':
      return detail.level === 'control'
        ? t(
            'settings.team.activity.terminalControl',
            '{{actor}} let {{target}} control a terminal',
            names
          )
        : t(
            'settings.team.activity.terminalWatch',
            '{{actor}} let {{target}} watch a terminal',
            names
          )
    case 'access.session.revoked':
      return t(
        'settings.team.activity.terminalTaken',
        '{{actor}} stopped sharing a terminal with {{target}}',
        names
      )
    case 'preview.started':
    case 'preview.audience':
      return detail.audience === 'everyone'
        ? t(
            'settings.team.activity.previewEveryone',
            '{{actor}} let everyone with the link see a preview of {{project}} (port {{port}})',
            names
          )
        : t(
            'settings.team.activity.previewProject',
            '{{actor}} let people with {{project}} see a preview of it (port {{port}})',
            names
          )
    case 'preview.stopped':
      return t(
        'settings.team.activity.previewStopped',
        '{{actor}} stopped a preview of {{project}} (port {{port}})',
        names
      )
    case 'github.connected':
      return t(
        'settings.team.activity.github',
        '{{actor}} connected the GitHub account {{login}}',
        names
      )
    case 'github.disconnected':
      return t(
        'settings.team.activity.githubGone',
        '{{actor}} disconnected their GitHub account',
        names
      )
    case 'terminal.started':
      return t('settings.team.activity.terminal', '{{actor}} started a terminal or agent', names)
    case 'roles.permission.changed': {
      const change = { ...names, permission: permissionName(detail.permission, t) }
      if (entry.detail.role === 'admin') {
        return detail.allowed
          ? t(
              'settings.team.activity.adminOn',
              '{{actor}} turned on for admins: {{permission}}',
              change
            )
          : t(
              'settings.team.activity.adminOff',
              '{{actor}} turned off for admins: {{permission}}',
              change
            )
      }
      return detail.allowed
        ? t(
            'settings.team.activity.memberOn',
            '{{actor}} turned on for members: {{permission}}',
            change
          )
        : t(
            'settings.team.activity.memberOff',
            '{{actor}} turned off for members: {{permission}}',
            change
          )
    }
    case 'agents.limits.changed': {
      const listed = (part: unknown): string[] => (Array.isArray(part) ? part.map(String) : [])
      const models = listed(detail.models)
      const choices = [
        ...models.slice(0, LISTED_MODELS),
        ...(models.length > LISTED_MODELS ? ['…'] : []),
        ...listed(detail.efforts).map(levelName),
        ...(detail.speeds ? [standardSpeedName(t), ...listed(detail.speeds)] : [])
      ]
      const change = {
        ...names,
        agent: entry.target?.name ?? String(detail.agent),
        choices: choices.join(', ')
      }
      return choices.length > 0
        ? t(
            'settings.team.activity.agentLimited',
            '{{actor}} limited what members can use with {{agent}} to: {{choices}}',
            change
          )
        : t(
            'settings.team.activity.agentUnlimited',
            '{{actor}} let members use every model, effort level and speed of {{agent}}',
            change
          )
    }
    default:
      // A newer server may record more than this app knows.
      return t('settings.team.activity.other', '{{actor}}: {{action}}', names)
  }
}
