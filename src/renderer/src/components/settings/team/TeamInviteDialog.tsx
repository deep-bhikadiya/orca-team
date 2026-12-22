import React, { useState } from 'react'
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { useMountedRef } from '@/hooks/useMountedRef'
import { useTranslate } from '@/i18n/use-translate'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { createTeamInvite, type AssignableTeamRole, type TeamInviteLink } from './team-client'

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const DAYS = [1, 3, 7, 30] as const

export function TeamInviteDialog({
  target,
  canInviteAdmins,
  onCreated,
  onClose
}: {
  target: RuntimeClientTarget
  canInviteAdmins: boolean
  onCreated: (link: TeamInviteLink) => void
  onClose: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const mounted = useMountedRef()
  const ids = React.useId()
  const [email, setEmail] = useState('')
  const [role, setRole] = useState<AssignableTeamRole>('member')
  const [days, setDays] = useState('3')
  const [busy, setBusy] = useState(false)
  const [emailError, setEmailError] = useState<string | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  const emailField = useFieldError(emailError)

  const submit = (event: React.FormEvent): void => {
    event.preventDefault()
    const address = email.trim()
    if (address && !EMAIL.test(address)) {
      setEmailError(t('settings.team.invite.emailInvalid', 'Enter a full email address.'))
      return
    }
    setBusy(true)
    setFailure(null)
    createTeamInvite(target, { role, email: address || null, expiresInHours: Number(days) * 24 })
      .then(
        (link) => mounted.current && onCreated(link),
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
            <DialogTitle>{t('settings.team.invite.title', 'Invite someone')}</DialogTitle>
            <DialogDescription>
              {t(
                'settings.team.invite.description',
                'Creates a link for one person. They choose their own password.'
              )}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor={`${ids}-email`}>
                {t('settings.team.invite.email', 'Email (optional)')}
              </Label>
              <Input
                id={`${ids}-email`}
                type="email"
                autoFocus
                autoComplete="off"
                value={email}
                onChange={(event) => {
                  setEmail(event.target.value)
                  setEmailError(null)
                }}
                {...emailField.props}
              />
              {emailField.hint ?? (
                <p className="text-xs text-muted-foreground">
                  {t('settings.team.invite.emailHint', 'With one, only that address can join.')}
                </p>
              )}
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2">
                <Label htmlFor={`${ids}-role`}>{t('settings.team.invite.role', 'Role')}</Label>
                <Select
                  value={role}
                  onValueChange={(next) => setRole(next === 'admin' ? 'admin' : 'member')}
                >
                  <SelectTrigger id={`${ids}-role`} className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="member">
                      {t('settings.team.role.member', 'Member')}
                    </SelectItem>
                    {canInviteAdmins ? (
                      <SelectItem value="admin">
                        {t('settings.team.role.admin', 'Admin')}
                      </SelectItem>
                    ) : null}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label htmlFor={`${ids}-days`}>
                  {t('settings.team.invite.expires', 'Works for')}
                </Label>
                <Select value={days} onValueChange={setDays}>
                  <SelectTrigger id={`${ids}-days`} className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {DAYS.map((count) => (
                      <SelectItem key={count} value={String(count)}>
                        {t('settings.team.invite.days', '{{count}} days', {
                          count,
                          defaultValue_one: '{{count}} day'
                        })}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <p className="text-xs text-muted-foreground">
              {role === 'admin'
                ? t(
                    'settings.team.invite.adminHint',
                    'Admins manage people and settings, and see every project.'
                  )
                : t(
                    'settings.team.invite.memberHint',
                    'Members see only the projects you choose after they join.'
                  )}
            </p>
            {failure ? (
              <p role="alert" className="text-xs text-destructive">
                {failure}
              </p>
            ) : null}
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" size="sm" onClick={onClose}>
              {t('settings.team.cancel', 'Cancel')}
            </Button>
            <Button type="submit" size="sm" disabled={busy}>
              {t('settings.team.invite.submit', 'Create link')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
