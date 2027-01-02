// Settings › Team: the people on a team server, their open invites and their projects.
import React, { useCallback, useEffect, useRef, useState } from 'react'
import { UserPlus } from 'lucide-react'
import { toast } from 'sonner'
import { useConfirmationDialog } from '@/lib/confirmation/confirmation-dialog-context'
import { Button } from '@/components/ui/button'
import { LoadingSpinner } from '@/components/ui/LoadingSpinner'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import type { TeamInvite, TeamUser } from '../../../../../shared/team/team-records'
import { teamRoleLabel } from '../../../../../shared/team/words/team-role-labels'
import { SettingsGroup } from '../section-layout/SettingsGroup'
import {
  canLimitAgents,
  canListTeamPeople,
  readTeamPeople,
  resetTeamAccess,
  revokeTeamInvite,
  setTeamRole,
  setTeamStatus,
  teamAllows
} from './team-client'
import { TeamAgentLimits } from './agent-limits/TeamAgentLimits'
import { TeamActivity } from './TeamActivity'
import { TeamDevices } from './TeamDevices'
import { TeamInviteDialog } from './TeamInviteDialog'
import { TeamLinkDialog, type TeamLinkShown } from './TeamLinkDialog'
import { TeamMemberRow, type TeamMemberAction } from './TeamMemberRow'
import { TeamProjectsDialog } from './TeamProjectsDialog'
import { TeamRoles } from './TeamRoles'
import type { TeamHost } from './use-team-host'

type People = { members: TeamUser[]; invites: TeamInvite[] }
type OpenDialog = { kind: 'invite' } | { kind: 'projects'; member: TeamUser }

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error)

export function TeamPane({ host }: { host: TeamHost }): React.JSX.Element {
  const { target, me } = host
  const canList = canListTeamPeople(me)
  const canInvite = teamAllows(me, 'members.invite')
  const canSetRoles = teamAllows(me, 'members.roles.manage')
  const t = useTranslate()
  const locale = useIntlLocale()
  const confirm = useConfirmationDialog()
  const [people, setPeople] = useState<People | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [dialog, setDialog] = useState<OpenDialog | null>(null)
  const [link, setLink] = useState<TeamLinkShown | null>(null)
  // Only the newest read lands: a slow one must not undo a later change.
  const reads = useRef({ latest: 0 })

  const reload = useCallback(async (): Promise<void> => {
    const read = ++reads.current.latest
    try {
      const next = await readTeamPeople(target, { list: canList, invite: canInvite })
      if (reads.current.latest === read) {
        setPeople(next)
        setFailure(null)
      }
    } catch (error) {
      if (reads.current.latest === read) {
        setFailure(messageOf(error))
      }
    }
  }, [target, canList, canInvite])

  useEffect(() => {
    const scope = reads.current
    const refresh = (): void => void reload()
    refresh()
    // Someone may have joined while this window was in the background.
    window.addEventListener('focus', refresh)
    return () => {
      scope.latest++
      window.removeEventListener('focus', refresh)
    }
  }, [reload])

  const run = async (id: string, change: () => Promise<unknown>): Promise<void> => {
    setBusyId(id)
    try {
      await change()
    } catch (error) {
      toast.error(messageOf(error))
    }
    await reload()
    setBusyId(null)
  }

  const act = async (member: TeamUser, action: TeamMemberAction): Promise<void> => {
    const name = member.displayName
    if (action === 'projects') {
      setDialog({ kind: 'projects', member })
    } else if (action === 'role') {
      const makeAdmin = member.role === 'member'
      const confirmed =
        !makeAdmin ||
        (await confirm({
          title: t('settings.team.confirm.admin', 'Make {{name}} an admin?', { name }),
          description: t(
            'settings.team.confirm.adminDetail',
            'Admins manage people and settings, and see every project and session.'
          ),
          confirmLabel: t('settings.team.action.makeAdmin', 'Make admin')
        }))
      if (confirmed) {
        await run(member.id, () => setTeamRole(target, member.id, makeAdmin ? 'admin' : 'member'))
      }
    } else if (action === 'status') {
      const next = member.status === 'suspended' ? 'active' : 'suspended'
      const confirmed =
        next === 'active' ||
        (await confirm({
          title: t('settings.team.confirm.suspend', 'Suspend {{name}}?', { name }),
          description: t(
            'settings.team.confirm.suspendDetail',
            'They are locked out until you reactivate them.'
          ),
          confirmLabel: t('settings.team.action.suspend', 'Suspend'),
          confirmVariant: 'destructive'
        }))
      if (confirmed) {
        await run(member.id, () => setTeamStatus(target, member.id, next))
      }
    } else if (action === 'reset') {
      const confirmed = await confirm({
        title: t('settings.team.confirm.reset', 'Reset access for {{name}}?', { name }),
        description: t(
          'settings.team.confirm.resetDetail',
          'Signs them out everywhere and disconnects their GitHub. You get a link for them to set a new password.'
        ),
        confirmLabel: t('settings.team.action.reset', 'Reset access'),
        confirmVariant: 'destructive'
      })
      if (confirmed) {
        await run(member.id, async () => {
          const created = await resetTeamAccess(target, member.id)
          setLink({
            ...created,
            title: t('settings.team.link.resetTitle', 'New link for {{name}}', { name })
          })
        })
      }
    } else {
      const confirmed = await confirm({
        title: t('settings.team.confirm.remove', 'Remove {{name}}?', { name }),
        description: t(
          'settings.team.confirm.removeDetail',
          'Signs them out everywhere and disconnects their GitHub. Their files stay on the server.'
        ),
        confirmLabel: t('settings.team.action.remove', 'Remove'),
        confirmVariant: 'destructive'
      })
      if (confirmed) {
        await run(member.id, () => setTeamStatus(target, member.id, 'removed'))
      }
    }
  }

  if (!people) {
    return failure ? (
      <div className="space-y-3 px-1" role="alert">
        <p className="text-sm text-destructive">{failure}</p>
        <Button variant="outline" size="sm" onClick={() => void reload()}>
          {t('settings.team.retry', 'Retry')}
        </Button>
      </div>
    ) : (
      <LoadingSpinner className="size-4" />
    )
  }

  const inviteButton = canInvite ? (
    <Button size="sm" onClick={() => setDialog({ kind: 'invite' })}>
      <UserPlus />
      {t('settings.team.action.invite', 'Invite')}
    </Button>
  ) : null
  return (
    <div className="space-y-6">
      {canList ? (
        <SettingsGroup title={t('settings.team.people', 'People')} action={inviteButton}>
          {people.members.map((member) => (
            <TeamMemberRow
              target={target}
              key={member.id}
              member={member}
              isSelf={member.id === me.user.id}
              busy={busyId === member.id}
              can={{
                projects: teamAllows(me, 'access.projects.manage'),
                role: canSetRoles,
                people: teamAllows(me, 'members.manage')
              }}
              onAction={(action) => void act(member, action)}
            />
          ))}
        </SettingsGroup>
      ) : null}
      {canInvite && (people.invites.length > 0 || !canList) ? (
        <SettingsGroup
          title={t('settings.team.invites', 'Open invites')}
          action={canList ? undefined : inviteButton}
        >
          {people.invites.length === 0 ? (
            <p className="py-4 text-sm text-muted-foreground">
              {t('settings.team.noInvites', 'Nobody is waiting to join.')}
            </p>
          ) : null}
          {people.invites.map((invite) => (
            <div
              key={invite.id}
              data-settings-row=""
              className="flex min-h-12 items-center gap-3 py-2"
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium">
                  {invite.email ?? t('settings.team.anyone', 'Anyone with the link')}
                </span>
                <span className="block truncate text-xs text-muted-foreground">
                  {t('settings.team.inviteLine', '{{role}} · until {{until}}', {
                    role: teamRoleLabel(invite.role, t),
                    until: new Date(invite.expiresAt).toLocaleString(locale, {
                      dateStyle: 'medium',
                      timeStyle: 'short'
                    })
                  })}
                </span>
              </span>
              <Button
                variant="outline"
                size="sm"
                disabled={busyId === invite.id || (invite.role === 'admin' && !canSetRoles)}
                onClick={() => void run(invite.id, () => revokeTeamInvite(target, invite.id))}
              >
                {t('settings.team.action.withdraw', 'Withdraw')}
              </Button>
            </div>
          ))}
        </SettingsGroup>
      ) : null}
      {me.user.role === 'owner' ? <TeamRoles target={target} /> : null}
      {canLimitAgents(me) ? <TeamAgentLimits target={target} /> : null}
      {teamAllows(me, 'devices.manage') ? <TeamDevices host={host} whose="others" /> : null}
      {teamAllows(me, 'team.audit.read') ? <TeamActivity target={target} /> : null}
      {dialog?.kind === 'invite' ? (
        <TeamInviteDialog
          target={target}
          canInviteAdmins={canSetRoles}
          onClose={() => setDialog(null)}
          onCreated={(created) => {
            setDialog(null)
            setLink({
              ...created,
              title: t('settings.team.link.inviteTitle', 'Invite link ready')
            })
            void reload()
          }}
        />
      ) : null}
      {dialog?.kind === 'projects' ? (
        <TeamProjectsDialog
          target={target}
          member={dialog.member}
          onClose={() => setDialog(null)}
        />
      ) : null}
      {link ? <TeamLinkDialog shown={link} onClose={() => setLink(null)} /> : null}
    </div>
  )
}
