import React, { useCallback, useEffect, useState } from 'react'
import { MonitorX } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { LoadingSpinner } from '@/components/ui/LoadingSpinner'
import { readTeamPreviewUrl } from '@/components/team-previews/team-preview-client'
import { useTranslate } from '@/i18n/use-translate'
import { teamPreviewSignInPath, type TeamPreviewLink } from './team-preview-link'

/** Goes on to the preview, by way of the sign-in page for someone who is not signed in here. */
export function TeamPreviewLinkPage({
  link,
  isSignedIn
}: {
  link: TeamPreviewLink
  isSignedIn: boolean
}): React.JSX.Element {
  const t = useTranslate()
  const [failure, setFailure] = useState<string | null>(null)
  const go = useCallback(() => {
    setFailure(null)
    if (!isSignedIn) {
      window.location.replace(teamPreviewSignInPath(link))
      return
    }
    readTeamPreviewUrl({ kind: 'local' }, link.previewId, link.path).then(
      (url) => window.location.replace(url),
      (error: unknown) => setFailure(error instanceof Error ? error.message : String(error))
    )
  }, [link, isSignedIn])
  useEffect(go, [go])

  if (failure === null) {
    return (
      <main className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-background text-foreground">
        <LoadingSpinner className="size-5" />
        <p className="text-sm text-muted-foreground">
          {t('web.teamPreview.opening', 'Opening the preview…')}
        </p>
      </main>
    )
  }
  return (
    <main className="flex min-h-dvh items-center justify-center bg-background px-4 py-6 text-foreground">
      <div className="flex w-full max-w-[520px] flex-col gap-5 rounded-lg border border-border bg-card p-5 shadow-sm">
        <div role="alert" className="flex items-start gap-3">
          <div className="flex size-9 shrink-0 items-center justify-center rounded-md border border-border bg-muted">
            <MonitorX size={18} aria-hidden />
          </div>
          <div className="min-w-0">
            <h1 className="text-base font-semibold leading-6">
              {t('web.teamPreview.failed', "Can't open this preview")}
            </h1>
            <p className="mt-1 text-sm leading-5 text-muted-foreground">{failure}</p>
          </div>
        </div>
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={go}>
            {t('web.teamPreview.retry', 'Try Again')}
          </Button>
          <Button onClick={() => window.location.replace(window.location.pathname)}>
            {t('web.teamPreview.openOrca', 'Open Orca')}
          </Button>
        </div>
      </div>
    </main>
  )
}
