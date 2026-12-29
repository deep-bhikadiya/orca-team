import React, { useState } from 'react'
import { Button } from '@/components/ui/button'
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store/index'
import { parseTeamServerAddress } from '../../../../../../shared/team/app-sign-in/team-server-address'
import { wasTeamServer } from '../account/team-access-notices'
import { teamServerEndpoint } from '../account/team-server-sign-in'
import { canSignInFromApp } from './team-sign-in-request'
import { TeamSignInForm } from './TeamSignInForm'

/** The way back in to a saved server, in the dialog that asks for a new access link. A team server takes the
 *  person's email and password there; `children` is the form for a link, for any other server or on request. */
export function TeamSignInAgain({
  environmentId,
  name,
  busy,
  setBusy,
  onSignedIn,
  onClose,
  children
}: {
  environmentId: string
  name: string
  busy: boolean
  setBusy: (busy: boolean) => void
  onSignedIn: () => void
  onClose: () => void
  children: React.ReactNode
}): React.ReactNode {
  const t = useTranslate()
  const [usesCode, setUsesCode] = useState(false)
  // Read once: signing in changes the saved server while the dialog closes.
  const [address] = useState(() => {
    const saved = useAppStore
      .getState()
      .runtimeEnvironments.find((environment) => environment.id === environmentId)
    const endpoint = saved && wasTeamServer(environmentId) ? teamServerEndpoint(saved) : undefined
    return endpoint && canSignInFromApp() && parseTeamServerAddress(endpoint).ok ? endpoint : null
  })
  if (!address || usesCode) {
    return children
  }
  return (
    <>
      <DialogHeader>
        <DialogTitle>
          {t('settings.teamAccount.signIn.againTitle', 'Sign in to {{name}} again', { name })}
        </DialogTitle>
        <DialogDescription>
          {t(
            'settings.teamAccount.signIn.againDescription',
            "What you had open here stays as it is. If you can't sign in, ask a team admin."
          )}
        </DialogDescription>
      </DialogHeader>
      <TeamSignInForm
        again={{ id: environmentId, name, address }}
        onBusyChange={setBusy}
        onSignedIn={onSignedIn}
        actions={(submit) => (
          <DialogFooter>
            <Button
              type="button"
              variant="link-muted"
              size="inline"
              className="sm:mr-auto sm:self-center"
              disabled={busy}
              onClick={() => setUsesCode(true)}
            >
              {t('settings.teamAccount.signIn.useCode', 'Use a code instead')}
            </Button>
            <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={onClose}>
              {t('settings.team.cancel', 'Cancel')}
            </Button>
            {submit}
          </DialogFooter>
        )}
      />
    </>
  )
}
