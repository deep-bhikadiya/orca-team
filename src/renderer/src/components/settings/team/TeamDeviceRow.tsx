import React from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { formatUiRelativeTime } from '@/i18n/relative-time-format'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import type { TeamDevice } from '../../../../../shared/team/team-records'
import { teamDeviceName } from '../../../../../shared/team/words/team-device-name'

export function TeamDeviceRow({
  device,
  readAt,
  busy,
  onEnd
}: {
  device: TeamDevice
  readAt: number
  busy: boolean
  onEnd: (() => void) | null
}): React.JSX.Element {
  const t = useTranslate()
  const locale = useIntlLocale()
  const name = teamDeviceName(device, t)
  const when = {
    signedIn: new Date(device.signedInAt).toLocaleString(locale, {
      dateStyle: 'medium',
      timeStyle: 'short'
    }),
    used: device.lastSeenAt ? formatUiRelativeTime(device.lastSeenAt - readAt, locale) : ''
  }
  return (
    <div data-settings-row="" className="flex min-h-12 items-center gap-3 py-2">
      <span className="min-w-0 flex-1">
        <span className="flex min-w-0 items-center gap-2">
          <span className="truncate text-sm font-medium">{name}</span>
          {device.current ? (
            <Badge variant="compactMuted">{t('settings.team.devices.this', 'This device')}</Badge>
          ) : null}
        </span>
        <span className="block truncate text-xs text-muted-foreground">
          {device.lastSeenAt
            ? t('settings.team.devices.line', 'Added {{signedIn}} · last connected {{used}}', when)
            : t('settings.team.devices.unused', 'Added {{signedIn}}', when)}
        </span>
      </span>
      {device.canEnd && onEnd ? (
        <Button
          variant="outline"
          size="sm"
          disabled={busy}
          onClick={onEnd}
          aria-label={
            device.current
              ? undefined
              : t('settings.team.devices.disconnectNamed', 'Disconnect {{device}}', {
                  device: name
                })
          }
        >
          {device.current
            ? t('settings.team.devices.signOut', 'Sign out')
            : t('settings.team.devices.disconnect', 'Disconnect')}
        </Button>
      ) : null}
    </div>
  )
}
