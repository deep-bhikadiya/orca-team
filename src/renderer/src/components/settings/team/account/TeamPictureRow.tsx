import React, { useRef, useState } from 'react'
import {
  BOT_AVATAR_ACCEPT,
  BotAvatarIntakeFailure
} from '@/components/bots/avatars/bot-avatar-intake'
import { useIntakeErrorMessage } from '@/components/bots/avatars/BotPictureIntakeLine'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { useTeamPicture } from '@/components/team-people/team-pictures'
import { errorMessage } from '#shared/errors/error-message'
import type { TeamHost } from '../use-team-host'
import { removeTeamPicture, uploadTeamPicture } from './team-account-client'

/** A person's own picture: chosen here, shown beside their name everywhere. */
export function TeamPictureRow({ host }: { host: TeamHost }): React.JSX.Element {
  const { target, me } = host
  const t = useTranslate()
  const intakeError = useIntakeErrorMessage()
  const chooser = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const picture = useTeamPicture(target, me.user.id)

  const save = async (change: () => Promise<void>): Promise<void> => {
    setBusy(true)
    setFailure(null)
    try {
      await change()
    } catch (error) {
      setFailure(
        error instanceof BotAvatarIntakeFailure ? intakeError(error.error) : errorMessage(error)
      )
    }
    setBusy(false)
  }

  return (
    <div data-settings-row="" className="flex min-h-12 flex-wrap items-center gap-x-3 gap-y-2 py-2">
      <span className="min-w-0 flex-1 basis-60">
        <span className="block text-sm font-medium">
          {t('settings.teamAccount.picture.title', 'Profile picture')}
        </span>
        <span className="block text-xs text-muted-foreground">
          {t(
            'settings.teamAccount.picture.hint',
            'People you share a project with see it beside your name.'
          )}
        </span>
        {failure ? (
          <span role="alert" className="block text-xs text-destructive">
            {failure}
          </span>
        ) : null}
      </span>
      <input
        ref={chooser}
        type="file"
        accept={BOT_AVATAR_ACCEPT}
        hidden
        data-team-picture-chooser=""
        onChange={(event) => {
          const file = event.target.files?.[0]
          // The same file can be chosen again after a failure.
          event.target.value = ''
          if (file) {
            void save(() => uploadTeamPicture(target, me.user.id, file))
          }
        }}
      />
      {picture ? (
        <Button
          variant="ghost"
          size="sm"
          disabled={busy}
          onClick={() => void save(() => removeTeamPicture(target, me.user.id))}
        >
          {t('settings.teamAccount.picture.remove', 'Remove')}
        </Button>
      ) : null}
      <Button variant="outline" size="sm" disabled={busy} onClick={() => chooser.current?.click()}>
        {picture
          ? t('settings.teamAccount.picture.change', 'Change picture')
          : t('settings.teamAccount.picture.upload', 'Upload picture')}
      </Button>
    </div>
  )
}
