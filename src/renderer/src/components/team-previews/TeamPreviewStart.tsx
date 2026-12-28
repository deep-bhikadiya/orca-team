import React, { useId, useState } from 'react'
import { ExternalLink } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import {
  TEAM_PREVIEW_AUDIENCES,
  type TeamPreviewAudience,
  type TeamPreviews
} from '../../../../shared/team/team-previews'

export function teamPreviewAudienceText(
  audience: TeamPreviewAudience,
  t: Translate
): { name: string; note: string } {
  return audience === 'everyone'
    ? {
        name: t('team.previews.everyone', 'Everyone'),
        note: t(
          'team.previews.everyoneNote',
          'Anyone with the link can open and use the app, without signing in.'
        )
      }
    : {
        name: t('team.previews.project', 'People with this project'),
        note: t('team.previews.projectNote', 'They sign in to Orca to see it.')
      }
}

/** Picks one of the running apps and who may see it. */
export function TeamPreviewStart({
  apps,
  linkPort,
  busy,
  onStart
}: {
  apps: TeamPreviews['apps']
  linkPort: number | undefined
  busy: boolean
  onStart: (port: number, audience: TeamPreviewAudience) => void
}): React.JSX.Element {
  const t = useTranslate()
  const id = useId()
  const [picked, setPicked] = useState(linkPort)
  const [audience, setAudience] = useState<TeamPreviewAudience>('project')
  const port = (apps.find((app) => app.port === picked) ?? apps[0])?.port
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <Label htmlFor={`${id}-app`}>{t('team.previews.app', 'Running app')}</Label>
        <Select value={String(port)} onValueChange={(value) => setPicked(Number(value))}>
          <SelectTrigger id={`${id}-app`} size="sm" className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {apps.map((app) => (
              <SelectItem key={app.port} value={String(app.port)}>
                {app.startedBy === 'you'
                  ? t('team.previews.yourApp', 'Port {{port}}, started by you', { port: app.port })
                  : t('team.previews.chatApp', 'Port {{port}}, started by a chat', {
                      port: app.port
                    })}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="flex flex-col gap-2">
        <Label id={`${id}-who`}>{t('team.previews.who', 'Who can see it')}</Label>
        <RadioGroup
          aria-labelledby={`${id}-who`}
          value={audience}
          onValueChange={(value) =>
            setAudience(TEAM_PREVIEW_AUDIENCES.find((one) => one === value) ?? 'project')
          }
        >
          {TEAM_PREVIEW_AUDIENCES.map((one) => {
            const { name, note } = teamPreviewAudienceText(one, t)
            return (
              <div
                key={one}
                className="flex items-start gap-3 rounded-lg border border-border p-3 has-[[data-state=checked]]:border-foreground/60 has-[[data-state=checked]]:bg-accent"
              >
                <RadioGroupItem
                  id={`${id}-${one}`}
                  value={one}
                  aria-describedby={`${id}-${one}-note`}
                  className="mt-0.5"
                />
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <Label htmlFor={`${id}-${one}`} variant="control">
                    {name}
                  </Label>
                  <p id={`${id}-${one}-note`} className="text-xs text-muted-foreground">
                    {note}
                  </p>
                </div>
              </div>
            )
          })}
        </RadioGroup>
      </div>
      <Button
        size="sm"
        className="self-start"
        disabled={busy || port === undefined}
        onClick={() => port !== undefined && onStart(port, audience)}
      >
        <ExternalLink />
        {t('team.previews.start', 'Open Preview')}
      </Button>
    </div>
  )
}
