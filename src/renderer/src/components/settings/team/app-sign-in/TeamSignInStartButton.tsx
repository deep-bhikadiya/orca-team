import React from 'react'
import { LogIn } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { LANDING_ACTION_BUTTON_CLASS } from '@/components/onboarding/landing/landing-layout'
import { isMainWindow } from '@/lib/workspace/ownership/window-ownership-client'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { isListedRemoteServer } from '#shared/remote-runtime/host-catalog/runtime-environments'
import { canSignInFromApp, requestTeamSignIn } from './team-sign-in-request'

/** Orca Team: the way in for an app that has no server yet, on the page it starts with. */
export function TeamSignInStartButton(): React.JSX.Element | null {
  const t = useTranslate()
  const hasServer = useAppStoreKey('runtimeEnvironments', (saved) =>
    saved.some(isListedRemoteServer)
  )
  return hasServer || !canSignInFromApp() || !isMainWindow() ? null : (
    <button className={LANDING_ACTION_BUTTON_CLASS} onClick={() => requestTeamSignIn()}>
      <LogIn className="size-3.5" />
      {t('settings.teamAccount.signIn.menu', 'Sign in to a team server…')}
    </button>
  )
}
