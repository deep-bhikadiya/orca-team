import React from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { CopyTextButton } from '@/components/clipboard/CopyTextButton'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { useTranslate } from '@/i18n/use-translate'
import type { RuntimeClientTarget } from '#shared/remote-runtime/host-catalog/runtime-client-target'
import {
  TEAM_PREVIEW_AUDIENCES,
  type TeamPreview,
  type TeamPreviewAudience
} from '../../../../shared/team/team-previews'
import { teamPreviewAudienceText } from '../../../../shared/team/words/team-preview-audience-text'
import { TeamFace } from '../team-people/TeamFace'

export function TeamPreviewRow({
  target,
  preview,
  isRunning,
  busy,
  onOpen,
  onAudience,
  onStop
}: {
  target: RuntimeClientTarget
  preview: TeamPreview
  isRunning: boolean
  busy: boolean
  onOpen: () => void
  onAudience: (audience: TeamPreviewAudience) => void
  onStop: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const { port, audience, url, startedBy, startedById, canChange } = preview
  const { name, note } = teamPreviewAudienceText(audience, t)
  return (
    <li className="flex flex-col gap-2 px-3 py-3">
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <span className="min-w-48 flex-1">
          <span className="flex min-w-0 items-center gap-2">
            <span className="truncate text-sm font-medium">
              {t('team.previews.port', 'Port {{port}}', { port })}
            </span>
            {isRunning ? null : (
              <Badge variant="compactOutline">
                {t('team.previews.notRunning', 'App not running')}
              </Badge>
            )}
          </span>
          <span className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
            {startedBy && startedById ? (
              <TeamFace target={target} userId={startedById} name={startedBy} />
            ) : null}
            <span className="min-w-0 truncate">
              {startedBy === null
                ? t('team.previews.byYou', 'Previewed by you')
                : t('team.previews.by', 'Previewed by {{person}}', { person: startedBy })}
            </span>
          </span>
        </span>
        <CopyTextButton
          // While it changes who can see it, the link may still name the person.
          text={busy ? '' : url}
          label={t('settings.team.link.copy', 'Copy link')}
          showLabel
          size="sm"
        />
        <Button size="sm" variant="outline" disabled={busy} onClick={onOpen}>
          {t('team.previews.open', 'Open')}
        </Button>
        {canChange ? (
          <Button size="sm" variant="outline" disabled={busy} onClick={onStop}>
            {t('team.previews.stop', 'Stop')}
          </Button>
        ) : null}
      </div>
      <div className="flex min-w-0 items-center gap-3">
        {canChange ? (
          <Select
            value={audience}
            disabled={busy}
            onValueChange={(value) => {
              const chosen = TEAM_PREVIEW_AUDIENCES.find((one) => one === value)
              if (chosen) {
                onAudience(chosen)
              }
            }}
          >
            <SelectTrigger
              size="xs"
              density="compact"
              aria-label={t('team.previews.who', 'Who can see it')}
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {TEAM_PREVIEW_AUDIENCES.map((one) => (
                <SelectItem key={one} value={one}>
                  {teamPreviewAudienceText(one, t).name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : (
          <span className="shrink-0 text-xs">{name}</span>
        )}
        <span className="min-w-0 text-xs text-muted-foreground">{note}</span>
      </div>
    </li>
  )
}
