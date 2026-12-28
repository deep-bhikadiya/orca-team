import type { ReactNode } from 'react'
import { ListRow } from '../components/list/ListRow'
import type { Translate } from '../i18n/mobile-i18n'
import { SettingsEmptyRow } from '../settings/settings-screen-frame'
import { runRpcOperation } from '../transport/rpc/rpc-operation'
import { teamDeviceName } from '../../../src/shared/team/words/team-device-name'
import { teamDeviceEnd, type PhoneTeamDevice } from './team-operations'
import { teamDateTime } from './team-read-rows'
import { TEAM_WRITE, type TeamPage } from './use-team-page'

/** One row for each device; tapping one asks before it is cut off. This phone has Log out instead. */
export function teamDeviceRows(
  devices: readonly PhoneTeamDevice[],
  page: TeamPage,
  t: Translate
): ReactNode {
  if (devices.length === 0) {
    return (
      <SettingsEmptyRow key="none">
        {t('settings.team.devices.none', 'No devices are signed in.')}
      </SettingsEmptyRow>
    )
  }
  return devices.map((device) => {
    const name = teamDeviceName(device, t)
    const isOther = device.userId !== page.me.user.id
    const canEnd = device.canEnd && !device.current
    const end = () =>
      page.ask({
        title:
          isOther && device.person
            ? t('settings.team.devices.endOther', 'Disconnect {{device}} of {{person}}?', {
                device: name,
                person: device.person
              })
            : t('settings.team.devices.end', 'Disconnect {{device}}?', { device: name }),
        message:
          device.userId === null
            ? t(
                'settings.team.devices.endPairedDetail',
                'It is cut off at once. To use it again, pair it again on the server.'
              )
            : t(
                'settings.team.devices.endDetail',
                'It is cut off at once. To use it again, sign in with the email and password.'
              ),
        confirmLabel: t('settings.team.devices.disconnect', 'Disconnect'),
        destructive: true,
        onConfirm: () =>
          void page.change((client) =>
            runRpcOperation(client, teamDeviceEnd, { deviceId: device.deviceId }, TEAM_WRITE)
          )
      })
    return (
      <ListRow
        key={device.deviceId}
        title={name}
        subtitle={
          device.lastSeenAt
            ? t('team.phone.lastConnected', 'Last connected {{when}}', {
                when: teamDateTime(device.lastSeenAt)
              })
            : t('team.phone.neverConnected', 'Never connected')
        }
        value={
          device.current
            ? t('settings.team.devices.this', 'This device')
            : canEnd
              ? t('settings.team.devices.disconnect', 'Disconnect')
              : undefined
        }
        accessibilityLabel={
          canEnd
            ? t('settings.team.devices.disconnectNamed', 'Disconnect {{device}}', { device: name })
            : undefined
        }
        disabled={canEnd && !page.canSave}
        onPress={canEnd ? end : undefined}
      />
    )
  })
}
