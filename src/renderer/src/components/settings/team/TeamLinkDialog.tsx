import React from 'react'
import { Check, Copy } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { useClipboardTextCopyFeedback } from '@/hooks/clipboard/use-clipboard-text-copy-feedback'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import type { TeamInviteLink } from './team-client'

export type TeamLinkShown = TeamInviteLink & { title: string }

/** The one time a link can be read: the server keeps only its hash. */
export function TeamLinkDialog({
  shown,
  onClose
}: {
  shown: TeamLinkShown
  onClose: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const locale = useIntlLocale()
  const { copyText, status } = useClipboardTextCopyFeedback(shown.url ?? '')
  const until = new Date(shown.invite.expiresAt).toLocaleString(locale, {
    dateStyle: 'medium',
    timeStyle: 'short'
  })
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-[480px]">
        <DialogHeader>
          <DialogTitle>{shown.title}</DialogTitle>
          <DialogDescription>
            {shown.url
              ? t(
                  'settings.team.link.description',
                  'Send this link to one person. It works once, until {{until}}, and is not shown again.',
                  { until }
                )
              : t(
                  'settings.team.link.noAddress',
                  'This server has no public address set, so there is no link to send.'
                )}
          </DialogDescription>
        </DialogHeader>
        {shown.url ? (
          <div className="flex items-center gap-2">
            <Input
              readOnly
              value={shown.url}
              aria-label={t('settings.team.link.label', 'Link')}
              onFocus={(event) => event.currentTarget.select()}
            />
            <Button size="sm" autoFocus onClick={() => void copyText()}>
              {status === 'copied' ? <Check /> : <Copy />}
              {status === 'copied'
                ? t('settings.team.link.copied', 'Copied')
                : t('settings.team.link.copy', 'Copy link')}
            </Button>
          </div>
        ) : null}
        <DialogFooter>
          <Button variant="ghost" size="sm" onClick={onClose}>
            {t('settings.team.link.done', 'Done')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
