import React, { useState } from 'react'
import { ExternalLink } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { useFieldError } from '@/components/ui/field-error'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useMountedRef } from '@/hooks/useMountedRef'
import { useTranslate } from '@/i18n/use-translate'
import { openAppHttpLink } from '@/lib/browser/navigation/app-http-link-open'
import type { RuntimeClientTarget } from '../../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { connectTeamGithub, type TeamGithubStatus } from './team-account-client'

const NEW_TOKEN_URL = 'https://github.com/settings/personal-access-tokens/new'
/** The server's own limits (`TeamGithubConnectParams`), whose refusal is not written for people. */
const TOKEN_LENGTH = { min: 20, max: 400 }

/** Takes a GitHub token once. It goes to the server and is never shown again. */
export function TeamGithubDialog({
  target,
  onConnected,
  onClose
}: {
  target: RuntimeClientTarget
  onConnected: (status: TeamGithubStatus) => void
  onClose: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const mounted = useMountedRef()
  const id = React.useId()
  const [token, setToken] = useState('')
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const field = useFieldError(failure)

  const submit = (event: React.FormEvent): void => {
    event.preventDefault()
    const value = token.trim()
    if (value.length < TOKEN_LENGTH.min || value.length > TOKEN_LENGTH.max) {
      setFailure(
        t('settings.teamAccount.github.notAToken', 'That does not look like a GitHub token.')
      )
      return
    }
    setBusy(true)
    setFailure(null)
    connectTeamGithub(target, value)
      .then(
        (status) => mounted.current && onConnected(status),
        (error: unknown) =>
          mounted.current && setFailure(error instanceof Error ? error.message : String(error))
      )
      .finally(() => mounted.current && setBusy(false))
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-[440px]">
        <form noValidate onSubmit={submit} className="contents">
          <DialogHeader>
            <DialogTitle>
              {t('settings.teamAccount.github.dialogTitle', 'Connect your GitHub account')}
            </DialogTitle>
            <DialogDescription>
              {t(
                'settings.teamAccount.github.dialogDescription',
                'Create a fine-grained token on GitHub for the repositories you work on, with read and write access to Contents and Pull requests.'
              )}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <Button
              type="button"
              variant="outline"
              size="sm"
              // The person's own browser is where they are signed in to GitHub.
              onClick={() => openAppHttpLink(NEW_TOKEN_URL, { destination: 'system' })}
            >
              <ExternalLink aria-hidden="true" />
              {t('settings.teamAccount.github.createToken', 'Create a token on GitHub')}
            </Button>
            <div className="space-y-2">
              <Label htmlFor={id}>{t('settings.teamAccount.github.token', 'GitHub token')}</Label>
              <Input
                id={id}
                type="password"
                autoFocus
                autoComplete="off"
                spellCheck={false}
                value={token}
                onChange={(event) => setToken(event.target.value)}
                {...field.props}
              />
              {field.hint}
              <p className="text-xs text-muted-foreground">
                {t(
                  'settings.teamAccount.github.tokenHint',
                  'The server checks it with GitHub, stores it encrypted and never shows it again.'
                )}
              </p>
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" size="sm" onClick={onClose}>
              {t('settings.team.cancel', 'Cancel')}
            </Button>
            <Button type="submit" size="sm" disabled={busy || !token.trim()}>
              {t('settings.teamAccount.github.connect', 'Connect')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
