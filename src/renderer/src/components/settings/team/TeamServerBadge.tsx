import React from 'react'
import { useScopeServerName } from '@/components/provider-accounts/use-provider-host-scope'
import { useTranslate } from '@/i18n/use-translate'
import { SettingsHostBadge } from '../host-scope/SettingsHostBadge'
import type { TeamHost } from './use-team-host'

/** Names the server a team page is about, which can differ from the host picked in Settings
 *  (`pickTeamHost`). Nothing in a browser, which has only the one. */
export function TeamServerBadge({ host }: { host: TeamHost | null }): React.JSX.Element | null {
  const t = useTranslate()
  const server = useScopeServerName(host?.target ?? { kind: 'local' })
  return server === null ? null : (
    <SettingsHostBadge
      hostName={server}
      lines={[t('settings.team.pageServer', 'This page is about {{server}}.', { server })]}
    />
  )
}
