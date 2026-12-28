import React from 'react'
import { lazyWithRetry } from '@/app-shell/startup/lazy-with-retry'
import { requestTeamPreviews, useTeamPreviewsRequest } from './team-previews-request'

const LazyTeamPreviewsDialog = lazyWithRetry(
  () => import('./TeamPreviewsDialog').then((m) => ({ default: m.TeamPreviewsDialog })),
  { reloadKey: 'team-previews-dialog' }
)

/** The previews that a menu, the Ports panel or a clicked link asked for. */
export function TeamPreviewsDialogHost(): React.JSX.Element | null {
  const request = useTeamPreviewsRequest()
  return request ? (
    <React.Suspense fallback={null}>
      <LazyTeamPreviewsDialog {...request} onClose={() => requestTeamPreviews(null)} />
    </React.Suspense>
  ) : null
}
