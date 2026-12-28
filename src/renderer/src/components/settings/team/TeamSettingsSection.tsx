import React from 'react'
import { LoadingSpinner } from '@/components/ui/LoadingSpinner'
import { useTranslate } from '@/i18n/use-translate'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { getRuntimeTargetHostId } from '@/runtime/rpc/targets/runtime-client-target'
import { SettingsSection } from '../section-layout/SettingsSection'
import type { SettingsSearchEntry } from '../search/settings-search'
import { TeamPane } from './TeamPane'
import { TeamServerBadge } from './TeamServerBadge'
import { useTeamHost } from './use-team-host'

export function TeamSettingsSection({
  mounted,
  picked,
  searchEntries
}: {
  mounted: boolean
  picked: RuntimeClientTarget
  searchEntries: SettingsSearchEntry[]
}): React.JSX.Element {
  const t = useTranslate()
  const host = useTeamHost(mounted, picked)
  return (
    <SettingsSection
      id="team"
      title={t('settings.team.title', 'Team')}
      description={t('settings.team.description', 'Who can use this server, and which projects.')}
      badgeAccessory={<TeamServerBadge host={host} />}
      searchEntries={searchEntries}
    >
      {!mounted ? null : host ? (
        <TeamPane key={getRuntimeTargetHostId(host.target)} host={host} />
      ) : (
        <LoadingSpinner className="size-4" />
      )}
    </SettingsSection>
  )
}
