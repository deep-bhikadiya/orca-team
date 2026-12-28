// Team › What each role may do. For the owner; each switch saves on its own.
import { MobileSwitch } from '../components/controls/MobileSwitch'
import { ListRow } from '../components/list/ListRow'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { NO_HOST_LIST_INPUT } from '../host-screen/catalog/host-list-queries'
import { SettingsNote, SettingsSection } from '../settings/settings-screen-frame'
import { runRpcOperation } from '../transport/rpc/rpc-operation'
import { TEAM_ROLE_CHOICES } from '../../../src/shared/team/team-role-permissions'
import {
  teamPermissionHint,
  teamPermissionLabel
} from '../../../src/shared/team/words/team-role-labels'
import { teamRolePermissionSet } from './team-operations'
import { teamReadRows } from './team-read-rows'
import { TEAM_WRITE, type TeamPage } from './use-team-page'
import { teamRolesQuery, useTeamQuery } from './use-team'

export function TeamRolesPage({ page }: { page: TeamPage }) {
  const t = useMobileTranslation()
  const roles = useTeamQuery(teamRolesQuery, page.server, NO_HOST_LIST_INPUT)
  return (
    <>
      <SettingsNote>
        {t(
          'settings.team.roles.description',
          'You can always do everything. Changes apply at once.'
        )}
      </SettingsNote>
      {(['admin', 'member'] as const).map((role) => (
        <SettingsSection
          key={role}
          title={
            role === 'admin'
              ? t('settings.team.roles.admins', 'Admins')
              : t('settings.team.roles.members', 'Members')
          }
          footer={
            role === 'admin'
              ? t(
                  'team.phone.adminsAlways',
                  "Admins always see every project and session, and can change Orca's settings."
                )
              : t(
                  'team.phone.membersAlways',
                  'Members use projects, terminals and agents only in the projects they were given.'
                )
          }
        >
          {teamReadRows(roles, t, (allowed) =>
            TEAM_ROLE_CHOICES[role].map((permission) => {
              const label = teamPermissionLabel(permission, t)
              return (
                <ListRow
                  key={permission}
                  title={label}
                  wrapTitle
                  subtitle={teamPermissionHint(permission, t) ?? undefined}
                  accessory={
                    <MobileSwitch
                      value={allowed[role].includes(permission)}
                      disabled={!page.canSave}
                      accessibilityLabel={label}
                      onValueChange={(on) =>
                        void page.change((client) =>
                          runRpcOperation(
                            client,
                            teamRolePermissionSet,
                            { role, permission, allowed: on },
                            TEAM_WRITE
                          )
                        )
                      }
                    />
                  }
                />
              )
            })
          )}
        </SettingsSection>
      ))}
    </>
  )
}
