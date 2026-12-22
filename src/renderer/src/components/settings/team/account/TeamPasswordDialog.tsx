import React, { useState } from 'react'
import { toast } from 'sonner'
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
import type { RuntimeClientTarget } from '../../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { changeTeamPassword } from './team-account-client'

/** The server's own minimum (`TEAM_PASSWORD_MIN_LENGTH`), which refuses a shorter one anyway. */
const MIN_LENGTH = 10

export function TeamPasswordDialog({
  target,
  email,
  onClose
}: {
  target: RuntimeClientTarget
  email: string
  onClose: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const mounted = useMountedRef()
  const ids = React.useId()
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [again, setAgain] = useState('')
  const [busy, setBusy] = useState(false)
  const [errors, setErrors] = useState<{ next?: string; again?: string; failure?: string }>({})
  const nextField = useFieldError(errors.next ?? null)
  const againField = useFieldError(errors.again ?? null)

  const submit = (event: React.FormEvent): void => {
    event.preventDefault()
    if (next.length < MIN_LENGTH) {
      setErrors({
        next: t('settings.teamAccount.password.tooShort', 'Use at least {{count}} characters.', {
          count: MIN_LENGTH
        })
      })
      return
    }
    if (next !== again) {
      setErrors({
        again: t('settings.teamAccount.password.mismatch', 'The two new passwords differ.')
      })
      return
    }
    setBusy(true)
    setErrors({})
    changeTeamPassword(target, { currentPassword: current, newPassword: next })
      .then(
        () => {
          toast.success(t('settings.teamAccount.password.changed', 'Password changed'), {
            description: t(
              'settings.teamAccount.password.changedDetail',
              'Your other browsers and devices were signed out.'
            )
          })
          if (mounted.current) {
            onClose()
          }
        },
        (error: unknown) =>
          mounted.current &&
          setErrors({ failure: error instanceof Error ? error.message : String(error) })
      )
      .finally(() => mounted.current && setBusy(false))
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-[440px]">
        <form noValidate onSubmit={submit} className="contents">
          <DialogHeader>
            <DialogTitle>
              {t('settings.teamAccount.password.change', 'Change password')}
            </DialogTitle>
            <DialogDescription>
              {t(
                'settings.teamAccount.password.description',
                'You stay signed in here. Your other browsers and devices are signed out.'
              )}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            {/* Lets a password manager save the new password under the right account. */}
            <input type="email" autoComplete="username" value={email} readOnly hidden />
            <div className="space-y-2">
              <Label htmlFor={`${ids}-current`}>
                {t('settings.teamAccount.password.current', 'Current password')}
              </Label>
              <Input
                id={`${ids}-current`}
                type="password"
                autoFocus
                autoComplete="current-password"
                value={current}
                onChange={(event) => setCurrent(event.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor={`${ids}-next`}>
                {t('settings.teamAccount.password.next', 'New password')}
              </Label>
              <Input
                id={`${ids}-next`}
                type="password"
                autoComplete="new-password"
                value={next}
                onChange={(event) => setNext(event.target.value)}
                {...nextField.props}
              />
              {nextField.hint}
            </div>
            <div className="space-y-2">
              <Label htmlFor={`${ids}-again`}>
                {t('settings.teamAccount.password.again', 'New password again')}
              </Label>
              <Input
                id={`${ids}-again`}
                type="password"
                autoComplete="new-password"
                value={again}
                onChange={(event) => setAgain(event.target.value)}
                {...againField.props}
              />
              {againField.hint}
            </div>
            {errors.failure ? (
              <p role="alert" className="text-xs text-destructive">
                {errors.failure}
              </p>
            ) : null}
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" size="sm" onClick={onClose}>
              {t('settings.team.cancel', 'Cancel')}
            </Button>
            <Button type="submit" size="sm" disabled={busy || !current || !next || !again}>
              {t('settings.teamAccount.password.change', 'Change password')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
