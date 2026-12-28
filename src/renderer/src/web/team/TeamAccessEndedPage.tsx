import React, { useEffect } from 'react'
import { UserRoundX } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import type { TeamAccessEnded } from '../../../../shared/team/team-access'
import { removeActiveRuntimeEnvironment } from '../runtime/client/web-runtime-session'
import { leaveToTeamSignIn } from './team-browser-sign-in'
import { teamPreviewSignInPath, type TeamPreviewLink } from './team-preview-link'

/** Takes Orca's place when this browser can't use the team server: nothing behind it would load. */
export function TeamAccessEndedPage({
  reason,
  previewLink
}: {
  reason: TeamAccessEnded
  /** What to show after signing in, instead of Orca. */
  previewLink: TeamPreviewLink | null
}): React.JSX.Element {
  const t = useTranslate()
  // The stored connection can't work again, not even once access is given back.
  useEffect(() => removeActiveRuntimeEnvironment(), [])

  const copy = {
    suspended: {
      title: t('web.teamAccess.suspended', 'Your account is suspended'),
      detail: t(
        'web.teamAccess.suspendedDetail',
        "You can't use this team server for now. Ask a team admin about it. Once they give access back, sign in again."
      )
    },
    removed: {
      title: t('web.teamAccess.removed', 'Your account was removed'),
      detail: t(
        'web.teamAccess.removedDetail',
        "You no longer have an account on this team server. If that's a mistake, ask a team admin for a new invite."
      )
    },
    'signed-out': {
      title: t('web.teamAccess.signedOut', 'You were signed out'),
      detail: t(
        'web.teamAccess.signedOutDetail',
        "This browser's sign-in ended, for example because your password was changed or this browser was disconnected. Sign in again. If that doesn't work, ask a team admin."
      )
    }
  }[reason]

  const signIn = (): void => {
    if (reason === 'signed-out') {
      // Most likely the same person: the sign-in page clears this browser if someone else signs in.
      window.location.assign(
        previewLink ? `${teamPreviewSignInPath(previewLink)}&again` : '/team/sign-in?again'
      )
      return
    }
    void leaveToTeamSignIn()
  }

  return (
    <main className="flex min-h-dvh items-center justify-center bg-background px-4 py-6 text-foreground">
      <div className="flex w-full max-w-[520px] flex-col gap-5 rounded-lg border border-border bg-card p-5 shadow-sm">
        <div role="alert" className="flex items-start gap-3">
          <div className="flex size-9 shrink-0 items-center justify-center rounded-md border border-border bg-muted">
            <UserRoundX size={18} aria-hidden />
          </div>
          <div className="min-w-0">
            <h1 className="text-base font-semibold leading-6">{copy.title}</h1>
            <p className="mt-1 text-sm leading-5 text-muted-foreground">{copy.detail}</p>
          </div>
        </div>
        <Button type="button" className="self-end" onClick={signIn}>
          {t('web.teamAccess.signIn', 'Go to sign-in')}
        </Button>
      </div>
    </main>
  )
}
