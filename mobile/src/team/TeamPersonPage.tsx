// Team › People › one person: their projects, their role, and ending their access.
import { useState } from 'react'
import { BottomDrawer } from '../components/bottom-drawer/BottomDrawer'
import { ListRow } from '../components/list/ListRow'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { NO_HOST_LIST_INPUT } from '../host-screen/catalog/host-list-queries'
import { SettingsEmptyRow, SettingsSection } from '../settings/settings-screen-frame'
import { runRpcOperation } from '../transport/rpc/rpc-operation'
import { teamRoleLabel } from '../../../src/shared/team/words/team-role-labels'
import { TeamAccessRow } from './TeamAccessRow'
import { teamBotHomesQuery, withoutBotHomes } from './team-bot-homes'
import { TeamFace } from './TeamFace'
import { TeamLinkContent } from './TeamLinkContent'
import {
  teamAccessReset,
  teamRoleSet,
  teamStatusSet,
  type PhoneTeamInviteLink,
  type PhoneTeamUser
} from './team-operations'
import { teamReadRows } from './team-read-rows'
import { TEAM_WRITE, type TeamPage } from './use-team-page'
import {
  teamAllows,
  teamGrantsQuery,
  useTeamPictures,
  useTeamProjects,
  useTeamQuery
} from './use-team'

export function TeamPersonPage({ page, person }: { page: TeamPage; person: PhoneTeamUser }) {
  const { me } = page
  const t = useMobileTranslation()
  const [link, setLink] = useState<PhoneTeamInviteLink | null>(null)
  const name = person.displayName
  const pictures = useTeamPictures(page, [person.id])
  const canChange =
    person.role !== 'owner' && person.id !== me.user.id && person.status !== 'removed'
  const canSetRole = canChange && teamAllows(me, 'members.roles.manage')
  const canManage = canChange && teamAllows(me, 'members.manage')
  const isSuspended = person.status === 'suspended'

  const setStatus = (status: PhoneTeamUser['status']) =>
    void page.change((client) =>
      runRpcOperation(client, teamStatusSet, { userId: person.id, status }, TEAM_WRITE)
    )
  const setRole = (role: 'admin' | 'member') =>
    void page.change((client) =>
      runRpcOperation(client, teamRoleSet, { userId: person.id, role }, TEAM_WRITE)
    )
  const changeRole = () =>
    person.role === 'admin'
      ? setRole('member')
      : page.ask({
          title: t('settings.team.confirm.admin', 'Make {{name}} an admin?', { name }),
          message: t(
            'settings.team.confirm.adminDetail',
            'Admins manage people and settings, and see every project and session.'
          ),
          confirmLabel: t('settings.team.action.makeAdmin', 'Make admin'),
          onConfirm: () => setRole('admin')
        })
  const suspend = () =>
    page.ask({
      title: t('settings.team.confirm.suspend', 'Suspend {{name}}?', { name }),
      message: t(
        'settings.team.confirm.suspendDetail',
        'They are locked out until you reactivate them.'
      ),
      confirmLabel: t('settings.team.action.suspend', 'Suspend'),
      destructive: true,
      onConfirm: () => setStatus('suspended')
    })
  const reset = () =>
    page.ask({
      title: t('settings.team.confirm.reset', 'Reset access for {{name}}?', { name }),
      message: t(
        'settings.team.confirm.resetDetail',
        'Signs them out everywhere and disconnects their GitHub. You get a link for them to set a new password.'
      ),
      confirmLabel: t('settings.team.action.reset', 'Reset access'),
      destructive: true,
      onConfirm: () =>
        void page.change(async (client) =>
          setLink(await runRpcOperation(client, teamAccessReset, { userId: person.id }, TEAM_WRITE))
        )
    })
  const remove = () =>
    page.ask({
      title: t('settings.team.confirm.remove', 'Remove {{name}}?', { name }),
      message: t(
        'settings.team.confirm.removeDetail',
        'Signs them out everywhere and disconnects their GitHub. Their files stay on the server.'
      ),
      confirmLabel: t('settings.team.action.remove', 'Remove'),
      destructive: true,
      onConfirm: () => setStatus('removed')
    })

  return (
    <>
      <SettingsSection first>
        <ListRow
          leading={<TeamFace userId={person.id} name={name} picture={pictures.get(person.id)} />}
          title={name}
          subtitle={person.email}
          value={
            person.status === 'removed'
              ? t('team.phone.removed', 'Removed')
              : isSuspended
                ? t('settings.team.suspended', 'Suspended')
                : teamRoleLabel(person.role, t)
          }
        />
      </SettingsSection>
      {person.role === 'member' &&
      person.status !== 'removed' &&
      teamAllows(me, 'access.projects.manage') ? (
        <PersonProjects page={page} person={person} />
      ) : null}
      {canSetRole || canManage ? (
        <SettingsSection>
          {canSetRole ? (
            <ListRow
              key="role"
              title={
                person.role === 'admin'
                  ? t('settings.team.action.makeMember', 'Make member')
                  : t('settings.team.action.makeAdmin', 'Make admin')
              }
              disabled={!page.canSave}
              onPress={changeRole}
            />
          ) : null}
          {canManage && !isSuspended ? (
            <ListRow
              key="reset"
              title={t('settings.team.action.reset', 'Reset access')}
              disabled={!page.canSave}
              onPress={reset}
            />
          ) : null}
          {canManage ? (
            <ListRow
              key="status"
              title={
                isSuspended
                  ? t('settings.team.action.reactivate', 'Reactivate')
                  : t('settings.team.action.suspend', 'Suspend')
              }
              disabled={!page.canSave}
              onPress={isSuspended ? () => setStatus('active') : suspend}
            />
          ) : null}
          {canManage ? (
            <ListRow
              key="remove"
              title={t('settings.team.action.remove', 'Remove')}
              destructive
              disabled={!page.canSave}
              onPress={remove}
            />
          ) : null}
        </SettingsSection>
      ) : null}
      <BottomDrawer visible={link !== null} onClose={() => setLink(null)}>
        {link ? (
          <TeamLinkContent
            title={t('settings.team.link.resetTitle', 'New link for {{name}}', { name })}
            link={link}
            onClose={() => setLink(null)}
          />
        ) : null}
      </BottomDrawer>
    </>
  )
}

function PersonProjects({ page, person }: { page: TeamPage; person: PhoneTeamUser }) {
  const t = useMobileTranslation()
  const projects = useTeamProjects(page.server)
  const grants = useTeamQuery(teamGrantsQuery, page.server, NO_HOST_LIST_INPUT)
  const botHomes = useTeamQuery(teamBotHomesQuery, page.server, NO_HOST_LIST_INPUT)
  const read = {
    data:
      grants.data &&
      botHomes.data &&
      projects.projects &&
      withoutBotHomes(projects.projects, botHomes.data).filter(({ isThread }) => !isThread),
    error: projects.error ?? grants.error ?? botHomes.error,
    refetch: () => {
      projects.refetch()
      void grants.refetch()
      void botHomes.refetch()
    }
  }
  return (
    <SettingsSection
      title={t('settings.team.action.projects', 'Projects')}
      footer={t('settings.team.projects.description', 'They see only the projects turned on here.')}
    >
      {teamReadRows(read, t, (list) =>
        list.length === 0 ? (
          <SettingsEmptyRow key="none">
            {t('team.phone.noProjects', 'There are no projects yet.')}
          </SettingsEmptyRow>
        ) : (
          list.map((project) => (
            <TeamAccessRow
              key={project.id}
              page={page}
              title={project.name}
              subtitle={project.folder}
              userId={person.id}
              projectId={project.id}
              granted={
                grants.data?.some(
                  (grant) => grant.userId === person.id && grant.projectId === project.id
                ) === true
              }
            />
          ))
        )
      )}
    </SettingsSection>
  )
}
