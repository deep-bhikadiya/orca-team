// Sharing a terminal: who else may see it or type in it. Each choice saves on its own.
import { useState } from 'react'
import { LIST_FACE_INSET, ListRow } from '../components/list/ListGroup'
import { PickerModal } from '../components/sheets/PickerModal'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { NO_HOST_LIST_INPUT } from '../host-screen/catalog/host-list-queries'
import { SettingsEmptyRow, SettingsSection } from '../settings/settings-screen-frame'
import { runRpcOperation } from '../transport/rpc/rpc-operation'
import type { TeamSessionAccessLevel } from '../../../src/shared/team/team-records'
import { TeamFace } from './TeamFace'
import {
  teamSessionAccessGrant,
  teamSessionAccessRevoke,
  type PhoneTeamUser
} from './team-operations'
import { teamReadRows } from './team-read-rows'
import { TEAM_WRITE, type TeamPage } from './use-team-page'
import {
  teamGrantsQuery,
  teamMembersQuery,
  teamSessionAccessQuery,
  teamTerminalsQuery,
  useTeamPictures,
  useTeamQuery
} from './use-team'

type Level = TeamSessionAccessLevel | 'none'

/** `terminals` are the handles of a tab's panes, separated by commas: they are shared together. */
export function TeamSharePage({
  page,
  terminals,
  projectId
}: {
  page: TeamPage
  terminals: string
  projectId: string
}) {
  const { server } = page
  const t = useMobileTranslation()
  const sessions = useTeamQuery(teamTerminalsQuery, server, { terminals })
  const members = useTeamQuery(teamMembersQuery, server, NO_HOST_LIST_INPUT)
  const projects = useTeamQuery(teamGrantsQuery, server, NO_HOST_LIST_INPUT)
  const access = useTeamQuery(teamSessionAccessQuery, server, NO_HOST_LIST_INPUT)
  const pictures = useTeamPictures(page, members.data?.map(({ id }) => id) ?? [])
  const [picking, setPicking] = useState<PhoneTeamUser | null>(null)
  const panes = sessions.data?.terminals ?? []
  const reads = [sessions, members, projects, access]
  const read = {
    // The owner and admins can already use every session.
    data: reads.every(({ data }) => data !== undefined)
      ? members.data?.filter(
          (member) =>
            member.role === 'member' &&
            member.status === 'active' &&
            panes.some(({ owner }) => owner?.id !== member.id)
        )
      : undefined,
    error: reads.find(({ error }) => error)?.error ?? null,
    refetch: () => reads.forEach((one) => void one.refetch())
  }
  const handlesFor = (userId: string) =>
    panes.flatMap(({ owner, terminal }) => (owner?.id === userId ? [] : [terminal]))
  /** The least of a tab's panes: one left out would show as private inside a shared tab. */
  const levelOf = (userId: string): Level => {
    const levels = handlesFor(userId).map(
      (terminal) =>
        access.data?.find((grant) => grant.userId === userId && grant.agentSessionId === terminal)
          ?.level ?? 'none'
    )
    return levels.includes('none') ? 'none' : levels.includes('view') ? 'view' : 'control'
  }
  const names: Record<Level, string> = {
    none: t('team.share.none', 'No access'),
    view: t('team.share.view', 'Can view'),
    control: t('team.share.control', 'Can type')
  }
  const change = (userId: string, level: Level) =>
    void page.change(async (client) => {
      for (const terminal of handlesFor(userId)) {
        await (level === 'none'
          ? runRpcOperation(client, teamSessionAccessRevoke, { userId, terminal }, TEAM_WRITE)
          : runRpcOperation(
              client,
              teamSessionAccessGrant,
              { userId, terminal, level },
              TEAM_WRITE
            ))
      }
    })

  return (
    <>
      <SettingsSection
        first
        separatorInset={LIST_FACE_INSET}
        footer={t(
          'team.share.description',
          'Only the person who started it, the owner and admins can use a session until you share it.'
        )}
      >
        {teamReadRows(read, t, (people) =>
          people.length === 0 ? (
            <SettingsEmptyRow key="none">
              {t('team.share.empty', 'There is nobody else to share it with.')}
            </SettingsEmptyRow>
          ) : (
            people.map((member) => {
              const level = levelOf(member.id)
              const hasProject = projects.data?.some(
                (grant) => grant.userId === member.id && grant.projectId === projectId
              )
              return (
                <ListRow
                  key={member.id}
                  leading={
                    <TeamFace
                      userId={member.id}
                      name={member.displayName}
                      picture={pictures.get(member.id)}
                    />
                  }
                  title={member.displayName}
                  subtitle={
                    hasProject
                      ? member.email
                      : t('team.share.needsProject', 'Give them this project first')
                  }
                  value={names[level]}
                  picker
                  // Access given earlier can still be taken away.
                  disabled={!page.canSave || (!hasProject && level === 'none')}
                  onPress={() => setPicking(member)}
                />
              )
            })
          )
        )}
      </SettingsSection>
      <PickerModal<Level>
        visible={picking !== null}
        title={t('team.share.accessFor', 'Access for {{name}}', {
          name: picking?.displayName ?? ''
        })}
        options={(['none', 'view', 'control'] as const).map((value) => ({
          value,
          label: names[value]
        }))}
        selected={picking ? levelOf(picking.id) : 'none'}
        onSelect={(level) => {
          if (picking) {
            change(picking.id, level)
          }
        }}
        onClose={() => setPicking(null)}
      />
    </>
  )
}
