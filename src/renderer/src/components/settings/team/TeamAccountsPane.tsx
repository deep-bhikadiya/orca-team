// Orca Team: AI provider accounts of a team server. A browser reaches them as the desktop app reaches a
// server's, because only that path can sign in on the server.
import React, { useEffect, useMemo, useState } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { isWebClientLocation } from '@/app-shell/platform/web-client-location'
import {
  getRuntimeTargetHostId,
  runtimeTargetEnvironmentId
} from '@/runtime/rpc/targets/runtime-client-target'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import type { TeamProviderKeys } from '../../../../../shared/team/team-records'
import { AccountsPane } from '../accounts/AccountsPane'
import type { AccountsPaneProps } from '../accounts/accounts-pane-types'
import type { SettingsHostScope } from '../../../runtime/hosts/selection/settings-host-scope'
import { readTeamProviderKeys } from './team-client'
import { useTeamHosts } from './use-team-host'

export function TeamAccountsPane(props: AccountsPaneProps): React.JSX.Element {
  const { target } = props.hostScope
  const team = useTeamHosts(true).find(
    (host) => getRuntimeTargetHostId(host.target) === getRuntimeTargetHostId(target)
  )
  const webServerId = useAppStoreKey('runtimeEnvironments', (environments) =>
    isWebClientLocation() ? (environments[0]?.id ?? null) : null
  )
  const webScope = useMemo<SettingsHostScope | null>(
    () =>
      webServerId
        ? { target: { kind: 'environment', environmentId: webServerId }, available: true }
        : null,
    [webServerId]
  )
  const scope = webScope ?? props.hostScope
  const environmentId = runtimeTargetEnvironmentId(scope.target)
  if (!team || !environmentId) {
    return <AccountsPane {...props} />
  }
  return (
    <div className="space-y-6">
      <TeamAccountsNotice environmentId={environmentId} admin={team.me.user.role !== 'member'} />
      <AccountsPane key={environmentId} {...props} hostScope={scope} />
    </div>
  )
}

function TeamAccountsNotice({
  environmentId,
  admin
}: {
  environmentId: string
  admin: boolean
}): React.JSX.Element {
  const t = useTranslate()
  const [keys, setKeys] = useState<TeamProviderKeys | null>(null)
  useEffect(() => {
    if (!admin) {
      return
    }
    let live = true
    readTeamProviderKeys({ kind: 'environment', environmentId }).then(
      (read) => live && setKeys(read),
      () => {}
    )
    return () => {
      live = false
    }
  }, [environmentId, admin])
  const names = [keys?.claude, keys?.codex].filter((name) => name != null)
  return (
    <div className="space-y-1 rounded-lg border border-border bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
      <p>
        {t(
          'settings.team.accounts.shared',
          'These accounts belong to the team server. Everyone on the team uses them.'
        )}
      </p>
      {names.length > 0 ? (
        <p>
          {t(
            'settings.team.accounts.key',
            'The server’s settings file also sets {{names}}, for sessions on “System default”.',
            { names: names.join(', ') }
          )}
        </p>
      ) : null}
    </div>
  )
}
