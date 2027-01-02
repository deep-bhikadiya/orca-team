// Team › Models, effort and speed: what members may use with each agent of this server.
import { useState } from 'react'
import { MobileAgentIcon } from '../components/icons/MobileAgentIcon'
import { LIST_LEADING_INSET, ListRow } from '../components/list/ListGroup'
import { mobileTuiAgentLabel } from '../agents/mobile-tui-agents'
import { NO_HOST_LIST_INPUT } from '../host-screen/catalog/host-list-queries'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { SettingsEmptyRow, SettingsNote, SettingsSection } from '../settings/settings-screen-frame'
import type { TuiAgent } from '../../../src/shared/agent-launch/catalog/tui-agent'
import { isTuiAgent } from '../../../src/shared/agent-launch/catalog/tui-agent-config'
import { optionCatalogAgent } from '../../../src/shared/agent-session/options/option-catalog-agent'
import { limitOf, type TeamAgentLimits } from '../../../src/shared/team/agent-limits'
import {
  agentLimitSummary,
  agentLimitWords
} from '../../../src/shared/team/words/team-agent-limit-words'
import { agentLimitRows } from './team-agent-limit-rows'
import { teamReadRows } from './team-read-rows'
import { TeamAgentLimitSheet } from './TeamAgentLimitSheet'
import type { TeamPage } from './use-team-page'
import { teamAgentLimitsQuery, teamUsableAgentsQuery, useTeamQuery } from './use-team'

export function TeamAgentLimitsPage({ page }: { page: TeamPage }) {
  const t = useMobileTranslation()
  const limits = useTeamQuery(teamAgentLimitsQuery, page.server, NO_HOST_LIST_INPUT)
  const usable = useTeamQuery(teamUsableAgentsQuery, page.server, NO_HOST_LIST_INPUT)
  const [opened, setOpened] = useState<TuiAgent | null>(null)

  const agentRows = (saved: TeamAgentLimits) => {
    if (usable.isPending || (usable.isFetching && !usable.data)) {
      return <SettingsEmptyRow>{t('common.loading', 'Loading…')}</SettingsEmptyRow>
    }
    const agents = [
      ...new Set([...(usable.data ?? []).map(optionCatalogAgent), ...Object.keys(saved)])
    ].filter(isTuiAgent)
    const rows = agents.map((agent) => {
      const limit = limitOf(saved, agent)
      return (
        <ListRow
          key={agent}
          leading={<MobileAgentIcon agentId={agent} size={18} />}
          title={mobileTuiAgentLabel(agent)}
          subtitle={agentLimitSummary(limit, agentLimitRows(agent, [], limit, t), t)}
          navigates
          onPress={() => setOpened(agent)}
        />
      )
    })
    if (!usable.data) {
      return [
        ...rows,
        <ListRow
          key=":failed"
          title={t('chat.harnessSwitch.loadFailed', "Couldn't load agents")}
          wrapTitle
          value={t('common.retry', 'Retry')}
          onPress={() => void usable.refetch()}
        />
      ]
    }
    return rows.length > 0 ? (
      rows
    ) : (
      <SettingsEmptyRow>
        {t('session.usePanelRouteActions.noEnabledAgents', 'No Enabled Agents')}
      </SettingsEmptyRow>
    )
  }

  return (
    <>
      <SettingsNote>{agentLimitWords(t).about}</SettingsNote>
      <SettingsSection separatorInset={LIST_LEADING_INSET}>
        {teamReadRows(limits, t, (saved) => agentRows(saved ?? {}))}
      </SettingsSection>
      {opened ? (
        <TeamAgentLimitSheet
          key={opened}
          page={page}
          agent={opened}
          limit={limitOf(limits.data ?? undefined, opened)}
          onClosed={() => setOpened(null)}
        />
      ) : null}
    </>
  )
}
