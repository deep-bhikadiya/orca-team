// Team › Activity: who did what and when, newest first.
import { useCallback, useEffect, useRef, useState } from 'react'
import { ListRow } from '../components/list/ListRow'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { SettingsEmptyRow, SettingsSection } from '../settings/settings-screen-frame'
import { runRpcOperation } from '../transport/rpc/rpc-operation'
import { hostRpcErrorText } from '../transport/rpc/rpc-refusal-message'
import { teamActivityText } from '../../../src/shared/team/words/team-activity-text'
import { teamActivityRead, type PhoneTeamActivity } from './team-operations'
import { useTeamDateTime } from './team-read-rows'
import type { TeamPage } from './use-team-page'
import { useTeamProjects } from './use-team'

export function TeamActivityPage({ page }: { page: TeamPage }) {
  const { client } = page.server
  const t = useMobileTranslation()
  const dateTime = useTeamDateTime()
  const { projects } = useTeamProjects(page.server)
  const [shown, setShown] = useState<PhoneTeamActivity | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  const [reading, setReading] = useState(true)
  // Only the newest read lands.
  const reads = useRef(0)

  const read = useCallback(
    async (beforeId?: number) => {
      if (!client) {
        return
      }
      const turn = ++reads.current
      setReading(true)
      setFailure(null)
      try {
        const next = await runRpcOperation(client, teamActivityRead, { beforeId })
        if (turn === reads.current) {
          setShown((before) =>
            beforeId && before ? { ...next, entries: [...before.entries, ...next.entries] } : next
          )
        }
      } catch (error) {
        if (turn === reads.current) {
          setFailure(hostRpcErrorText(error, t))
        }
      }
      if (turn === reads.current) {
        setReading(false)
      }
    },
    [client, t]
  )
  useEffect(() => {
    void read()
    return () => {
      reads.current++
    }
  }, [read])

  const names = new Map(projects?.map((project) => [project.id, project.name]))
  return (
    <SettingsSection first>
      {(shown?.entries ?? []).map((entry) => (
        <ListRow
          key={entry.id}
          title={teamActivityText(entry, names, t)}
          wrapTitle
          subtitle={dateTime(entry.at)}
        />
      ))}
      {failure !== null ? (
        <ListRow
          key="failed"
          title={failure}
          wrapTitle
          value={t('common.retry', 'Retry')}
          onPress={() => void read(shown?.entries.at(-1)?.id)}
        />
      ) : reading ? (
        <SettingsEmptyRow key="reading">{t('common.loading', 'Loading…')}</SettingsEmptyRow>
      ) : shown?.entries.length === 0 ? (
        <SettingsEmptyRow key="none">
          {t('settings.team.activity.empty', 'Nothing yet.')}
        </SettingsEmptyRow>
      ) : shown?.more ? (
        <ListRow
          key="older"
          title={t('settings.team.activity.older', 'Show older')}
          accent
          onPress={() => void read(shown.entries.at(-1)?.id)}
        />
      ) : null}
    </SettingsSection>
  )
}
