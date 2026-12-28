import type { TeamDevice } from '../team-records'
import type { TeamTranslate } from './team-role-labels'

const SYSTEMS: readonly (readonly [RegExp, string])[] = [
  [/mac/i, 'Mac'],
  [/win/i, 'Windows'],
  [/iphone/i, 'iPhone'],
  [/ipad/i, 'iPad'],
  [/linux|android/i, 'Linux']
]

/** Orca names a browser after `navigator.platform`, such as "Web browser (MacIntel)". */
export function teamDeviceName(
  device: Pick<TeamDevice, 'name' | 'userId' | 'lastSeenAt'>,
  t: TeamTranslate
): string {
  if (device.userId !== null && !device.lastSeenAt) {
    return t('settings.team.devices.unfinished', 'Sign-in not finished')
  }
  const platform = /^Web browser \((.+)\)$/.exec(device.name)?.[1]
  const system = SYSTEMS.find(([test]) => platform && test.test(platform))?.[1]
  return system
    ? t('settings.team.devices.browser', 'Browser on {{system}}', { system })
    : device.name
}
