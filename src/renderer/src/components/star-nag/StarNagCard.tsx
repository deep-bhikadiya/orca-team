import { Suspense, useEffect, useState } from 'react'
import { lazyWithRetry } from '@/app-shell/startup/lazy-with-retry'
import { useAppStoreFieldsWhen } from '@/store/use-app-store-keys'
import { selectProactiveSurfaceBusy } from '@/store/onboarding/onboarding-settled-gate'
import type { StarNagMode } from './StarNagCardBody'
import { ORCA_TEAM_REPOSITORY_URL } from '../../../../shared/team/repository-url'

const ORCA_REPO_URL = ORCA_TEAM_REPOSITORY_URL

const LazyStarNagCardBody = lazyWithRetry(
  () => import('./StarNagCardBody').then((module) => ({ default: module.StarNagCardBody })),
  { reloadKey: 'star-nag-card-body' }
)

const openOrcaRepoUrl = (): Promise<void> => window.api.shell.openUrl(ORCA_REPO_URL)

/** Main owns visibility thresholds and GitHub checks. Keep the card until explicit action; nonterminal exits persist a cooldown. */
export function StarNagCard(): React.JSX.Element | null {
  const [visible, setVisible] = useState(false)
  const [busy, setBusy] = useState(false)
  const [mode, setMode] = useState<StarNagMode>('gh')

  useEffect(() => {
    const unsubscribeShow = window.api.starNag.onShow((payload) => {
      setMode(payload?.mode === 'web' ? 'web' : 'gh')
      setVisible(true)
    })
    const unsubscribeHide = window.api.starNag.onHide(() => {
      setBusy(false)
      setVisible(false)
    })
    return () => {
      unsubscribeShow()
      unsubscribeHide()
    }
  }, [])

  // Threshold prompts can arrive independently of the agent completion observer.
  const blocked = useAppStoreFieldsWhen(
    visible,
    ['activeContextualTourId', 'activeModal', 'contextualToursOnboardingVisible'],
    selectProactiveSurfaceBusy,
    false
  )
  if (!visible || (blocked && !busy)) {
    return null
  }

  return (
    <Suspense fallback={null}>
      <LazyStarNagCardBody
        mode={mode}
        busy={busy}
        onSetMode={setMode}
        onSetBusy={setBusy}
        onSetVisible={setVisible}
        openRepoUrl={openOrcaRepoUrl}
      />
    </Suspense>
  )
}
