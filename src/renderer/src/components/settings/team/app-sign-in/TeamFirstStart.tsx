// Orca Team: a fresh app asks for the team server before Orca's own first-run guide.
import React, { useState } from 'react'
import { lazyWithRetry } from '@/app-shell/startup/lazy-with-retry'
import { OnboardingLanguageLoading } from '@/components/onboarding/OnboardingLanguageLoading'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import logo from '../../../../../../../resources/logo.svg'
import { ONBOARDING_FLOW_VERSION } from '../../../../../../shared/onboarding/onboarding-defaults'
import type { OnboardingState } from '../../../../../../shared/onboarding/onboarding-state-types'
import { isListedRemoteServer } from '../../../../../../shared/remote-runtime/host-catalog/runtime-environments'
import { canSignInFromApp, rememberNoTeamServer, usesNoTeamServer } from './team-sign-in-request'
import { TeamSignInForm } from './TeamSignInForm'

// On its own, so that asking for the team server does not wait for the whole guide.
const OnboardingFlow = lazyWithRetry(() => import('@/components/onboarding/OnboardingFlow'), {
  reloadKey: 'onboarding-flow'
})

type FirstStartProps = {
  onboarding: OnboardingState
  onOnboardingChange: (state: OnboardingState) => void
}

export default function TeamFirstStart(props: FirstStartProps): React.JSX.Element {
  const settled = useAppStoreKey('runtimeEnvironmentCatalogSettled')
  const hasServer = useAppStoreKey('runtimeEnvironments', (saved) =>
    saved.some(isListedRemoteServer)
  )
  // Decided once: signing in saves a server while the form is still finishing.
  const [asks, setAsks] = useState<boolean | null>(() =>
    canSignInFromApp() && !usesNoTeamServer() && props.onboarding.lastCompletedStep < 0
      ? null
      : false
  )
  if (asks === null && settled) {
    setAsks(!hasServer)
  }
  if (asks === null) {
    return <OnboardingLanguageLoading />
  }
  const skip = (): void => {
    rememberNoTeamServer()
    setAsks(false)
  }
  return asks ? <FirstSignIn {...props} onSkip={skip} /> : <OnboardingFlow {...props} />
}

function FirstSignIn({
  onOnboardingChange,
  onSkip
}: FirstStartProps & { onSkip: () => void }): React.JSX.Element {
  const t = useTranslate()
  // The guide sets up agents on this computer, and a team's agents run on its server.
  const closeGuide = async (): Promise<void> => {
    try {
      onOnboardingChange(
        await window.api.onboarding.update({
          flowVersion: ONBOARDING_FLOW_VERSION,
          closedAt: Date.now(),
          outcome: 'dismissed',
          lastCompletedStep: -1,
          checklist: { dismissed: true }
        })
      )
    } catch {
      onSkip()
    }
  }
  return (
    // Below the dialogs that the form can open, unlike the guide.
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="team-first-start-title"
      className="scrollbar-sleek fixed inset-0 z-40 overflow-y-auto bg-background text-foreground"
      data-team-first-start=""
    >
      <div
        className="absolute inset-x-0 top-0 h-8"
        style={{ WebkitAppRegion: 'drag' } as React.CSSProperties}
      />
      <div className="flex min-h-full items-center justify-center px-6 py-12">
        <div className="w-full max-w-sm space-y-6">
          <img src={logo} alt="" aria-hidden="true" className="h-9 w-auto invert dark:invert-0" />
          <div className="space-y-2">
            <h1 id="team-first-start-title" className="text-2xl font-semibold tracking-tight">
              {t('settings.teamAccount.signIn.title', 'Sign in to your team server')}
            </h1>
            <p className="text-sm text-muted-foreground">
              {t(
                'settings.teamAccount.signIn.description',
                'Your projects, terminals and agents run on the server, so they are the same on every computer you use.'
              )}
            </p>
          </div>
          <TeamSignInForm
            onSignedIn={() => void closeGuide()}
            actions={(submit, busy) => (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                <Button
                  type="button"
                  variant="link-muted"
                  size="sm"
                  className="px-0"
                  disabled={busy}
                  onClick={onSkip}
                >
                  {t('settings.teamAccount.signIn.withoutServer', 'Use Orca without a team server')}
                </Button>
                {submit}
              </div>
            )}
          />
        </div>
      </div>
    </div>
  )
}
