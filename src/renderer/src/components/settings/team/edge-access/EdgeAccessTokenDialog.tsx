import React, { useEffect, useState } from 'react'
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
import { readIpcErrorDetail } from '@/runtime/errors/ipc-error'
import type { EdgeAccessApi, EdgeAccessStatus } from '../../../../../../shared/team/edge-access-api'
import { edgeAccessApi, edgeAccessHost, edgeAccessProblem } from './edge-access-client'

/** Enter, replace or remove the Cloudflare Access token of one server. The secret is never read back. */
export function EdgeAccessTokenDialog({
  endpoint,
  refusal,
  onChanged,
  onClose,
  onCloseAutoFocus
}: {
  endpoint: string
  /** The connection error that led here, for a caller that has not explained it yet. */
  refusal?: string
  /** After a save or a removal, so the caller can try the server again. */
  onChanged: () => void
  onClose: () => void
  onCloseAutoFocus?: (event: Event) => void
}): React.JSX.Element | null {
  const api = edgeAccessApi()
  return api ? (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-[440px]" onCloseAutoFocus={onCloseAutoFocus}>
        <EdgeAccessTokenForm
          api={api}
          endpoint={endpoint}
          refusal={refusal}
          onClose={onClose}
          onChanged={onChanged}
        />
      </DialogContent>
    </Dialog>
  ) : null
}

function EdgeAccessTokenForm({
  api,
  endpoint,
  refusal,
  onChanged,
  onClose
}: {
  api: EdgeAccessApi
  endpoint: string
  refusal?: string
  onChanged: () => void
  onClose: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const mounted = useMountedRef()
  const id = React.useId()
  const host = edgeAccessHost(endpoint)
  const [status, setStatus] = useState<EdgeAccessStatus | null>(null)
  const [clientId, setClientId] = useState('')
  const [secret, setSecret] = useState('')
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const field = useFieldError(failure)

  useEffect(() => {
    let current = true
    api.read(endpoint).then(
      (next) => current && setStatus(next),
      () => undefined
    )
    return () => {
      current = false
    }
  }, [api, endpoint])

  const run = (change: Promise<EdgeAccessStatus>, done: string): void => {
    setBusy(true)
    setFailure(null)
    change.then(
      () => {
        toast.success(done)
        onClose()
        onChanged()
      },
      (error: unknown) => {
        if (mounted.current) {
          setBusy(false)
          setFailure(readIpcErrorDetail(error) ?? String(error))
        }
      }
    )
  }

  const problem = edgeAccessProblem(refusal, t)
  const saved = status?.source === 'app' || status?.source === 'unreadable'
  const current =
    status?.source === 'app'
      ? t('settings.edgeAccess.saved', 'Orca uses the token {{clientId}} for this server.', {
          clientId: status.clientId
        })
      : status?.source === 'unreadable'
        ? t(
            'settings.edgeAccess.unreadable',
            "A token is saved, but this computer can't decrypt it. Enter it again."
          )
        : status?.source === 'file'
          ? t(
              'settings.edgeAccess.fromFile',
              'Orca uses the token {{clientId}} from the edge-access.json file. A token you enter here is used instead.',
              { clientId: status.clientId }
            )
          : null

  return (
    <form
      noValidate
      className="contents"
      onSubmit={(event) => {
        event.preventDefault()
        // React sends a portal's events to its parent, which can be the add-server form.
        event.stopPropagation()
        run(
          api.save({ endpoint, clientId, clientSecret: secret }),
          t('settings.edgeAccess.savedToast', 'Access token saved')
        )
      }}
    >
      <DialogHeader>
        <DialogTitle>{t('settings.edgeAccess.title', 'Cloudflare Access token')}</DialogTitle>
        <DialogDescription>
          {t(
            'settings.edgeAccess.description',
            'Cloudflare Access can stand in front of {{host}}. Ask whoever runs the server for its service token.',
            { host }
          )}
        </DialogDescription>
      </DialogHeader>
      <div className="space-y-4">
        {problem ? (
          <p role="alert" className="text-xs text-destructive">
            {problem.detail}
          </p>
        ) : null}
        {current ? <p className="text-xs text-muted-foreground wrap-anywhere">{current}</p> : null}
        <div className="space-y-2">
          <Label htmlFor={`${id}-id`}>{t('settings.edgeAccess.clientId', 'Client ID')}</Label>
          <Input
            id={`${id}-id`}
            autoFocus
            autoComplete="off"
            spellCheck={false}
            className="font-mono"
            value={clientId}
            onChange={(event) => setClientId(event.target.value)}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor={`${id}-secret`}>
            {t('settings.edgeAccess.clientSecret', 'Client Secret')}
          </Label>
          <Input
            id={`${id}-secret`}
            type="password"
            autoComplete="off"
            spellCheck={false}
            value={secret}
            onChange={(event) => setSecret(event.target.value)}
            {...field.props}
          />
          {field.hint}
          <p className="text-xs text-muted-foreground">
            {t(
              'settings.edgeAccess.secretHint',
              'Orca stores it encrypted on this computer, sends it only to {{host}} and never shows it again.',
              { host }
            )}
          </p>
        </div>
      </div>
      <DialogFooter>
        {saved ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="sm:mr-auto"
            disabled={busy}
            onClick={() =>
              run(
                api.remove(endpoint),
                t('settings.edgeAccess.removedToast', 'Access token removed')
              )
            }
          >
            {t('settings.edgeAccess.remove', 'Remove token')}
          </Button>
        ) : null}
        <Button type="button" variant="ghost" size="sm" onClick={onClose}>
          {t('settings.team.cancel', 'Cancel')}
        </Button>
        <Button type="submit" size="sm" disabled={busy || !clientId.trim() || !secret.trim()}>
          {saved
            ? t('settings.edgeAccess.replace', 'Replace')
            : t('settings.edgeAccess.save', 'Save')}
        </Button>
      </DialogFooter>
    </form>
  )
}
