import React from 'react'
import { LoadingSpinner } from '@/components/ui/LoadingSpinner'
import { useTranslate } from '@/i18n/use-translate'
import { getRuntimeTargetHostId } from '@/runtime/rpc/targets/runtime-client-target'
import type { RuntimeClientTarget } from '../../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import type { SettingsSearchEntry } from '../../search/settings-search'
import { SettingsSection } from '../../section-layout/SettingsSection'
import { TeamServerBadge } from '../TeamServerBadge'
import { pickTeamHost, useTeamHosts } from '../use-team-host'
import { TeamAccountPane } from './TeamAccountPane'

export function TeamAccountSettingsSection({
  mounted,
  picked,
  searchEntries
}: {
  mounted: boolean
  picked: RuntimeClientTarget
  searchEntries: SettingsSearchEntry[]
}): React.JSX.Element {
  const t = useTranslate()
  const host = pickTeamHost(useTeamHosts(mounted), picked)
  return (
    <SettingsSection
      id="team-account"
      title={t('settings.teamAccount.title', 'Your account')}
      description={t(
        'settings.teamAccount.description',
        'Who you are on this team server, your password and your GitHub account.'
      )}
      badgeAccessory={<TeamServerBadge host={host} />}
      searchEntries={searchEntries}
    >
      {!mounted ? null : host ? (
        <TeamAccountPane key={getRuntimeTargetHostId(host.target)} host={host} />
      ) : (
        <LoadingSpinner className="size-4" />
      )}
    </SettingsSection>
  )
}
