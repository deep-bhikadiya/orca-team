import React from 'react'
import { lazyWithRetry } from '@/app-shell/startup/lazy-with-retry'
import { useTeamSignInRequest } from './team-sign-in-request'

const LazyTeamSignInDialog = lazyWithRetry(
  () => import('./TeamSignInDialog').then((m) => ({ default: m.TeamSignInDialog })),
  { reloadKey: 'team-sign-in-dialog' }
)

/** The sign-in that a menu, a page or a toast asked for. */
export function TeamSignInDialogHost(): React.JSX.Element | null {
  const { request } = useTeamSignInRequest()
  return request ? (
    <React.Suspense fallback={null}>
      <LazyTeamSignInDialog server={request.server} />
    </React.Suspense>
  ) : null
}
