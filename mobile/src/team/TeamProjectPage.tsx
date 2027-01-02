// A project on a team server: previews of its apps, who can open it, and its GitHub repositories.
import type { ReactNode } from 'react'
import { LIST_FACE_INSET, ListRow } from '../components/list/ListGroup'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { NO_HOST_LIST_INPUT } from '../host-screen/catalog/host-list-queries'
import { SettingsEmptyRow, SettingsSection } from '../settings/settings-screen-frame'
import { runRpcOperation } from '../transport/rpc/rpc-operation'
import { teamRoleLabel } from '../../../src/shared/team/words/team-role-labels'
import { TeamAccessRow } from './TeamAccessRow'
import { TeamFace } from './TeamFace'
import { teamRepositoryLink, teamRepositoryUnlink } from './team-operations'
import { TeamPreviewsSection } from './TeamPreviewsSection'
import { teamReadRows } from './team-read-rows'
import { TEAM_WRITE, type TeamPage } from './use-team-page'
import {
  teamAllows,
  teamGrantsQuery,
  teamMembersQuery,
  teamRepositoriesQuery,
  useTeamPictures,
  useTeamProjects,
  useTeamQuery
} from './use-team'

export function TeamProjectPage({ page, projectId }: { page: TeamPage; projectId: string }) {
  const { me } = page
  const { projects } = useTeamProjects(page.server)
  const isThread = projects?.find(({ id }) => id === projectId)?.isThread === true
  return (
    <>
      {me.previewsApps ? <TeamPreviewsSection page={page} projectId={projectId} /> : null}
      {teamAllows(me, 'access.projects.manage') && !isThread ? (
        <ProjectPeople page={page} projectId={projectId} />
      ) : null}
      {me.linksRepositories ? <ProjectRepositories page={page} projectId={projectId} /> : null}
    </>
  )
}

function ProjectPeople({ page, projectId }: { page: TeamPage; projectId: string }) {
  const t = useMobileTranslation()
  const members = useTeamQuery(teamMembersQuery, page.server, NO_HOST_LIST_INPUT)
  const grants = useTeamQuery(teamGrantsQuery, page.server, NO_HOST_LIST_INPUT)
  const pictures = useTeamPictures(page, members.data?.map(({ id }) => id) ?? [])
  const read = {
    data: grants.data ? members.data : undefined,
    error: members.error ?? grants.error,
    refetch: () => {
      void members.refetch()
      void grants.refetch()
    }
  }
  return (
    <SettingsSection
      title={t('settings.team.people', 'People')}
      separatorInset={LIST_FACE_INSET}
      footer={t(
        'team.projectPeople.description',
        'Members see this project only when they are turned on here.'
      )}
    >
      {teamReadRows(read, t, (list) =>
        list.map((person) =>
          person.role === 'member' ? (
            <TeamAccessRow
              key={person.id}
              page={page}
              leading={
                <TeamFace
                  userId={person.id}
                  name={person.displayName}
                  picture={pictures.get(person.id)}
                />
              }
              title={person.displayName}
              subtitle={person.email}
              userId={person.id}
              projectId={projectId}
              granted={
                grants.data?.some(
                  (grant) => grant.userId === person.id && grant.projectId === projectId
                ) === true
              }
            />
          ) : (
            <ListRow
              key={person.id}
              leading={
                <TeamFace
                  userId={person.id}
                  name={person.displayName}
                  picture={pictures.get(person.id)}
                />
              }
              title={person.displayName}
              subtitle={t('team.projectPeople.always', '{{role}} · always has access', {
                role: teamRoleLabel(person.role, t)
              })}
            />
          )
        )
      )}
    </SettingsSection>
  )
}

function ProjectRepositories({ page, projectId }: { page: TeamPage; projectId: string }) {
  const t = useMobileTranslation()
  const repositories = useTeamQuery(teamRepositoriesQuery, page.server, { projectId })
  const pictures = useTeamPictures(
    page,
    repositories.data?.linked.map(({ addedById }) => addedById) ?? []
  )
  const needsAdmin = repositories.data?.found.some((repository) => !repository.canLink) === true
  const link = (fullName: string) =>
    void page.change((client) =>
      runRpcOperation(client, teamRepositoryLink, { projectId, fullName }, TEAM_WRITE)
    )
  const unlink = (repoId: number, fullName: string) =>
    page.ask({
      title: t('team.phone.unlinkTitle', 'Unlink {{repository}}?', { repository: fullName }),
      message: t(
        'team.phone.unlinkDetail',
        "Git in this project stops using people's GitHub accounts for it."
      ),
      confirmLabel: t('team.projectGithub.unlink', 'Unlink'),
      destructive: true,
      onConfirm: () =>
        void page.change((client) =>
          runRpcOperation(client, teamRepositoryUnlink, { projectId, repoId }, TEAM_WRITE)
        )
    })
  return (
    <SettingsSection
      title={t('team.projectGithub.menu', 'GitHub repositories')}
      footer={
        needsAdmin
          ? t(
              'team.projectGithub.askAdmin',
              'Ask a team admin to link more repositories or to unlink one.'
            )
          : undefined
      }
    >
      {teamReadRows(repositories, t, ({ linked, found, canUnlink }): ReactNode[] =>
        linked.length + found.length === 0
          ? [
              <SettingsEmptyRow key="none">
                {t(
                  'team.projectGithub.empty',
                  'This project has no GitHub repository yet. Add one as a Git remote, then link it here.'
                )}
              </SettingsEmptyRow>
            ]
          : [
              ...linked.flatMap(({ repoId, fullName, canPush, addedBy, addedById }) => [
                <ListRow
                  key={fullName}
                  title={fullName}
                  subtitleIcon={
                    addedBy && addedById ? (
                      <TeamFace
                        userId={addedById}
                        name={addedBy}
                        picture={pictures.get(addedById)}
                        size={16}
                      />
                    ) : undefined
                  }
                  subtitle={[
                    addedBy
                      ? t('team.projectGithub.linkedBy', 'Linked by {{person}}', {
                          person: addedBy
                        })
                      : t('team.projectGithub.linked', 'Linked'),
                    ...(canPush ? [] : [t('team.projectGithub.readOnly', 'Read only')])
                  ].join(' · ')}
                  value={canUnlink ? t('team.projectGithub.unlink', 'Unlink') : undefined}
                  disabled={canUnlink && !page.canSave}
                  onPress={canUnlink ? () => unlink(repoId, fullName) : undefined}
                />,
                canPush ? null : (
                  <ListRow
                    key={`${fullName} push`}
                    title={t('team.projectGithub.allowPush', 'Allow pushing')}
                    accent
                    accessibilityLabel={`${t('team.projectGithub.allowPush', 'Allow pushing')}, ${fullName}`}
                    disabled={!page.canSave}
                    onPress={() => link(fullName)}
                  />
                )
              ]),
              ...found.map(({ remote, fullName, canLink }) => (
                <ListRow
                  key={fullName}
                  title={fullName}
                  subtitle={
                    remote === null
                      ? t('team.projectGithub.foundSubmodule', 'Not linked · submodule')
                      : t('team.projectGithub.found', 'Not linked · remote {{remote}}', { remote })
                  }
                  value={canLink ? t('team.projectGithub.link', 'Link') : undefined}
                  disabled={canLink && !page.canSave}
                  onPress={canLink ? () => link(fullName) : undefined}
                />
              ))
            ]
      )}
    </SettingsSection>
  )
}
