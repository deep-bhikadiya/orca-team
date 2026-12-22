import React, { useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'
import { useConfirmationDialog } from '@/components/dismiss/confirmation/confirmation-dialog-context'
import { Button } from '@/components/ui/button'
import { useMountedRef } from '@/hooks/useMountedRef'
import { useTranslate } from '@/i18n/use-translate'
import { SettingsGroup } from '../../section-layout/SettingsGroup'
import type { TeamHost } from '../use-team-host'
import { disconnectTeamGithub, readTeamGithub, type TeamGithubStatus } from './team-account-client'
import { dismissTeamGithubNotice } from './team-github-notice'
import { TeamGithubDialog } from './TeamGithubDialog'

/** The GitHub account git and gh use in this person's sessions on the team server. */
export function TeamGithubGroup({ host }: { host: TeamHost }): React.JSX.Element {
  const { target, me } = host
  const t = useTranslate()
  const confirm = useConfirmationDialog()
  const mounted = useMountedRef()
  const [status, setStatus] = useState<TeamGithubStatus | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  const [connecting, setConnecting] = useState(false)
  const [busy, setBusy] = useState(false)

  const show = useCallback(
    (reading: Promise<TeamGithubStatus>): Promise<void> =>
      reading.then(
        (next) => {
          if (mounted.current) {
            setStatus(next)
            setFailure(null)
          }
        },
        (error: unknown) => {
          if (mounted.current) {
            setFailure(error instanceof Error ? error.message : String(error))
          }
        }
      ),
    [mounted]
  )
  useEffect(() => void show(readTeamGithub(target)), [show, target])

  const newTerminals = t(
    'settings.teamAccount.github.newTerminals',
    'Terminals and agents that are already open keep the old setting, so open new ones.'
  )

  const disconnect = async (): Promise<void> => {
    const confirmed = await confirm({
      title: t('settings.teamAccount.github.confirmDisconnect', 'Disconnect {{login}}?', {
        login: status?.login ?? 'GitHub'
      }),
      description: t(
        'settings.teamAccount.github.confirmDisconnectDetail',
        'The server forgets the token. To end the token itself, delete it on GitHub.'
      ),
      confirmLabel: t('settings.teamAccount.github.disconnect', 'Disconnect'),
      confirmVariant: 'destructive'
    })
    if (!confirmed) {
      return
    }
    setBusy(true)
    try {
      await disconnectTeamGithub(target)
      toast.success(t('settings.teamAccount.github.disconnected', 'GitHub disconnected'), {
        description: newTerminals
      })
      await show(readTeamGithub(target))
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String(error))
    } finally {
      if (mounted.current) {
        setBusy(false)
      }
    }
  }

  const hint = status?.connected
    ? t(
        'settings.teamAccount.github.connectedHint',
        'Git and gh in your terminals and agents use this account.'
      )
    : me.user.role === 'owner'
      ? t(
          'settings.teamAccount.github.ownerHint',
          "Git and gh in your terminals and agents use the server's own GitHub setup until you connect."
        )
      : t(
          'settings.teamAccount.github.missingHint',
          "Git and gh in your terminals and agents can't sign in to GitHub until you connect."
        )

  return (
    <SettingsGroup title={t('settings.teamAccount.github.title', 'GitHub')}>
      <div data-settings-row="" className="flex min-h-12 items-center gap-3 py-2">
        {failure ? (
          <>
            <p role="alert" className="min-w-0 flex-1 text-xs text-destructive">
              {failure}
            </p>
            <Button variant="outline" size="sm" onClick={() => void show(readTeamGithub(target))}>
              {t('settings.teamAccount.github.retry', 'Try again')}
            </Button>
          </>
        ) : (
          <>
            <span className="min-w-0 flex-1" aria-live="polite">
              <span className="block truncate text-sm font-medium">
                {!status
                  ? t('settings.teamAccount.github.checking', 'Checking…')
                  : status.connected
                    ? t('settings.teamAccount.github.connectedAs', 'Connected as {{login}}', {
                        login: status.login ?? ''
                      })
                    : t('settings.teamAccount.github.notConnected', 'Not connected')}
              </span>
              {status ? <span className="block text-xs text-muted-foreground">{hint}</span> : null}
            </span>
            {status?.connected ? (
              <Button variant="ghost" size="sm" disabled={busy} onClick={() => void disconnect()}>
                {t('settings.teamAccount.github.disconnect', 'Disconnect')}
              </Button>
            ) : null}
            {status ? (
              <Button
                variant="outline"
                size="sm"
                disabled={busy}
                onClick={() => setConnecting(true)}
              >
                {status.connected
                  ? t('settings.teamAccount.github.replace', 'Replace')
                  : t('settings.teamAccount.github.connect', 'Connect')}
              </Button>
            ) : null}
          </>
        )}
      </div>
      {connecting ? (
        <TeamGithubDialog
          target={target}
          onConnected={(next) => {
            setStatus(next)
            setConnecting(false)
            dismissTeamGithubNotice(me.user.id)
            toast.success(
              t('settings.teamAccount.github.connectedAs', 'Connected as {{login}}', {
                login: next.login ?? ''
              }),
              { description: newTerminals }
            )
          }}
          onClose={() => setConnecting(false)}
        />
      ) : null}
    </SettingsGroup>
  )
}
