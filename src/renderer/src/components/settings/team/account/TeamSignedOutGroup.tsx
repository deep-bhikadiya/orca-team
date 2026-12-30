// Settings › Your account in the app while no team server lets this person in.
import React from 'react'
import { Button } from '@/components/ui/button'
import { LoadingSpinner } from '@/components/ui/LoadingSpinner'
import { useTranslate } from '@/i18n/use-translate'
import { connectRuntimeHostAndReloadProjects } from '@/runtime/hosts/connections/runtime-environment-explicit-connect'
import { useRuntimeStatusByEnvironmentId } from '@/store/slices/runtime-status/views/use-runtime-status-view'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { isRuntimeHostPairingRefused } from '#shared/remote-runtime/host-status/runtime-host-status'
import { SettingsGroup } from '../../section-layout/SettingsGroup'
import { requestTeamSignIn } from '../app-sign-in/team-sign-in-request'
import { wasTeamServer } from './team-access-notices'
import { useTeamLogOut } from './use-team-log-out'

export function TeamSignedOutGroup(): React.JSX.Element {
  const t = useTranslate()
  const statuses = useRuntimeStatusByEnvironmentId()
  const servers = useAppStoreKey('runtimeEnvironments').filter(({ id }) => wasTeamServer(id))
  const { logOut, loggingOut } = useTeamLogOut()
  return (
    <SettingsGroup title={t('settings.teamAccount.servers.title', 'Team server')}>
      {servers.map(({ id, name }) => {
        const entry = statuses.get(id)
        const refused = isRuntimeHostPairingRefused(entry)
        // Orca tries again on its own only while the person has not disconnected it.
        const disconnected = !refused && entry?.snapshot?.retired === true
        const connecting =
          !entry?.snapshot || ['unknown', 'connecting', 'ready'].includes(entry.snapshot.transport)
        return (
          <div key={id} data-settings-row="" className="flex min-h-12 items-center gap-3 py-2">
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium">{name}</span>
              <span className="block text-xs text-muted-foreground">
                {refused
                  ? t('settings.teamAccount.servers.signedOut', 'You are signed out.')
                  : disconnected
                    ? t('settings.teamAccount.servers.disconnected', 'Disconnected.')
                    : connecting
                      ? t('settings.teamAccount.servers.connecting', 'Connecting…')
                      : t(
                          'settings.teamAccount.servers.unreachable',
                          "Orca can't reach this server right now. It keeps trying."
                        )}
              </span>
            </span>
            {refused ? (
              <Button size="sm" onClick={() => requestTeamSignIn({ id, name })}>
                {t('settings.teamAccount.ended.signInAgain', 'Sign in again')}
              </Button>
            ) : connecting && !disconnected ? (
              <LoadingSpinner className="size-4" />
            ) : (
              <>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={loggingOut}
                  onClick={() => void logOut({ kind: 'environment', environmentId: id })}
                >
                  {t('settings.teamAccount.logOut.action', 'Log out')}
                </Button>
                {disconnected ? (
                  <Button size="sm" onClick={() => void connectRuntimeHostAndReloadProjects(id)}>
                    {t('settings.teamAccount.servers.connect', 'Connect')}
                  </Button>
                ) : null}
              </>
            )}
          </div>
        )
      })}
      <div data-settings-row="" className="flex min-h-12 items-center gap-3 py-2">
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-medium">
            {servers.length === 0
              ? t('settings.teamAccount.servers.none', 'You are not signed in')
              : t('settings.teamAccount.servers.other', 'Another team server')}
          </span>
          <span className="block text-xs text-muted-foreground">
            {t(
              'settings.teamAccount.servers.hint',
              "Use your team's address, or the invite link a team admin sent you."
            )}
          </span>
        </span>
        <Button
          variant={servers.length === 0 ? 'default' : 'outline'}
          size="sm"
          onClick={() => requestTeamSignIn()}
        >
          {t('settings.teamAccount.signIn.action', 'Sign in')}
        </Button>
      </div>
    </SettingsGroup>
  )
}
