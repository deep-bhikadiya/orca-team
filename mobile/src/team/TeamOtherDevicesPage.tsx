// Team › Everyone else's devices: the browsers and apps other people are signed in on.
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { NO_HOST_LIST_INPUT } from '../host-screen/catalog/host-list-queries'
import { SettingsSection } from '../settings/settings-screen-frame'
import { teamDeviceRows } from './team-device-rows'
import { TeamFace } from './TeamFace'
import { teamReadRows, useTeamDateTime } from './team-read-rows'
import type { TeamPage } from './use-team-page'
import { teamDevicesQuery, useTeamPictures, useTeamQuery } from './use-team'

export function TeamOtherDevicesPage({ page }: { page: TeamPage }) {
  const t = useMobileTranslation()
  const dateTime = useTeamDateTime()
  const devices = useTeamQuery(teamDevicesQuery, page.server, NO_HOST_LIST_INPUT)
  const others = devices.data?.filter((device) => device.userId !== page.me.user.id)
  const pictures = useTeamPictures(page, others?.map(({ userId }) => userId) ?? [])
  if (!others || others.length === 0) {
    return (
      <SettingsSection first>
        {teamReadRows(devices, t, () => teamDeviceRows([], page, t, dateTime))}
      </SettingsSection>
    )
  }
  const owners = [...new Set(others.map((device) => device.userId))]
  return owners.map((userId, index) => {
    const list = others.filter((device) => device.userId === userId)
    return (
      <SettingsSection
        key={userId ?? 'paired'}
        first={index === 0}
        trailing={
          userId === null ? undefined : (
            <TeamFace
              userId={userId}
              name={list[0]?.person ?? ''}
              picture={pictures.get(userId)}
              size={20}
            />
          )
        }
        title={
          userId === null
            ? t('settings.team.devices.paired', 'Paired without signing in')
            : (list[0]?.person ?? userId)
        }
        footer={
          userId === null
            ? t('settings.team.devices.pairedDetail', 'They can do everything the owner can.')
            : undefined
        }
      >
        {teamDeviceRows(list, page, t, dateTime)}
      </SettingsSection>
    )
  })
}
