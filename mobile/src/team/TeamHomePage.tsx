import { ListRow } from '../components/list/ListRow'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { SettingsSection } from '../settings/settings-screen-frame'
import { TeamAccountSections } from './TeamAccountSections'
import type { TeamPage } from './use-team-page'
import { canListTeamPeople, canManageTeam, teamAllows } from './use-team'

export type TeamSubpage = 'people' | 'roles' | 'devices' | 'activity'

/** The person's own account first, then what they may do for the whole team. */
export function TeamHomePage({
  page,
  onOpen
}: {
  page: TeamPage
  onOpen: (subpage: TeamSubpage) => void
}) {
  const { me } = page
  const t = useMobileTranslation()
  const rows: [TeamSubpage, string, boolean][] = [
    [
      'people',
      t('settings.team.people', 'People'),
      canListTeamPeople(me) || teamAllows(me, 'members.invite')
    ],
    ['roles', t('settings.team.roles.title', 'What each role may do'), me.user.role === 'owner'],
    [
      'devices',
      t('settings.team.devices.others', "Everyone else's devices"),
      teamAllows(me, 'devices.manage')
    ],
    ['activity', t('settings.team.activity.title', 'Activity'), teamAllows(me, 'team.audit.read')]
  ]
  return (
    <>
      {canManageTeam(me) ? (
        <SettingsSection first title={t('team.phone.everyone', 'Everyone on this server')}>
          {rows.map(([subpage, title, shown]) =>
            shown ? (
              <ListRow key={subpage} title={title} navigates onPress={() => onOpen(subpage)} />
            ) : null
          )}
        </SettingsSection>
      ) : null}
      <TeamAccountSections page={page} />
    </>
  )
}
