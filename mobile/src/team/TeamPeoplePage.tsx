// Team › People: everyone on the server and the invites nobody has used yet.
import { useState } from 'react'
import { LIST_FACE_INSET, ListRow } from '../components/list/ListGroup'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { NO_HOST_LIST_INPUT } from '../host-screen/catalog/host-list-queries'
import { SettingsEmptyRow, SettingsSection } from '../settings/settings-screen-frame'
import { runRpcOperation } from '../transport/rpc/rpc-operation'
import { teamRoleLabel } from '../../../src/shared/team/words/team-role-labels'
import { TeamFace } from './TeamFace'
import { TeamInviteSheet } from './TeamInviteSheet'
import { teamInviteRevoke, type PhoneTeamInvite } from './team-operations'
import { teamReadRows, useTeamDateTime } from './team-read-rows'
import { TEAM_WRITE, type TeamPage } from './use-team-page'
import {
  canListTeamPeople,
  teamAllows,
  teamInvitesQuery,
  teamMembersQuery,
  useTeamPictures,
  useTeamQuery
} from './use-team'

export function TeamPeoplePage({
  page,
  onOpenPerson
}: {
  page: TeamPage
  onOpenPerson: (userId: string) => void
}) {
  const { me, server } = page
  const t = useMobileTranslation()
  const dateTime = useTeamDateTime()
  const canList = canListTeamPeople(me)
  const canInvite = teamAllows(me, 'members.invite')
  const members = useTeamQuery(teamMembersQuery, server, NO_HOST_LIST_INPUT, canList)
  const invites = useTeamQuery(teamInvitesQuery, server, NO_HOST_LIST_INPUT, canInvite)
  const pictures = useTeamPictures(page, members.data?.map(({ id }) => id) ?? [])
  const [inviting, setInviting] = useState(false)

  const withdraw = (invite: PhoneTeamInvite) =>
    page.ask({
      title: t('team.phone.withdrawTitle', 'Withdraw this invite?'),
      message: t('team.phone.withdrawDetail', 'Its link stops working at once.'),
      confirmLabel: t('settings.team.action.withdraw', 'Withdraw'),
      destructive: true,
      onConfirm: () =>
        void page.change((client) =>
          runRpcOperation(client, teamInviteRevoke, { inviteId: invite.id }, TEAM_WRITE)
        )
    })

  return (
    <>
      {canInvite ? (
        <SettingsSection
          first
          footer={t(
            'settings.team.invite.description',
            'Creates a link for one person. They choose their own password.'
          )}
        >
          <ListRow
            title={t('settings.team.invite.title', 'Invite someone')}
            accent
            disabled={!page.canSave}
            onPress={() => setInviting(true)}
          />
        </SettingsSection>
      ) : null}
      {canList ? (
        <SettingsSection
          first={!canInvite}
          title={t('settings.team.people', 'People')}
          separatorInset={LIST_FACE_INSET}
        >
          {teamReadRows(members, t, (list) =>
            list.map((member) => (
              <ListRow
                key={member.id}
                leading={
                  <TeamFace
                    userId={member.id}
                    name={member.displayName}
                    picture={pictures.get(member.id)}
                  />
                }
                title={
                  member.id === me.user.id
                    ? t('team.phone.personYou', '{{name}} (you)', { name: member.displayName })
                    : member.displayName
                }
                subtitle={member.email}
                value={
                  member.status === 'suspended'
                    ? t('settings.team.suspended', 'Suspended')
                    : teamRoleLabel(member.role, t)
                }
                navigates
                onPress={() => onOpenPerson(member.id)}
              />
            ))
          )}
        </SettingsSection>
      ) : null}
      {canInvite ? (
        <SettingsSection title={t('settings.team.invites', 'Open invites')}>
          {teamReadRows(invites, t, (list) =>
            list.length === 0 ? (
              <SettingsEmptyRow key="none">
                {t('settings.team.noInvites', 'Nobody is waiting to join.')}
              </SettingsEmptyRow>
            ) : (
              list.map((invite) => {
                const canWithdraw =
                  invite.role !== 'admin' || teamAllows(me, 'members.roles.manage')
                return (
                  <ListRow
                    key={invite.id}
                    title={invite.email ?? t('settings.team.anyone', 'Anyone with the link')}
                    subtitle={t('settings.team.inviteLine', '{{role}} · until {{until}}', {
                      role: teamRoleLabel(invite.role, t),
                      until: dateTime(invite.expiresAt)
                    })}
                    value={canWithdraw ? t('settings.team.action.withdraw', 'Withdraw') : undefined}
                    disabled={canWithdraw && !page.canSave}
                    onPress={canWithdraw ? () => withdraw(invite) : undefined}
                  />
                )
              })
            )
          )}
        </SettingsSection>
      ) : null}
      <TeamInviteSheet page={page} visible={inviting} onClose={() => setInviting(false)} />
    </>
  )
}
