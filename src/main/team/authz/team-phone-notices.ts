// Orca Team: which notifications reach a phone while Orca is closed on it. One quotes an agent and names its
// project, so a member's phone gets it only when that person may open the session it is about.
import type { MobileNotificationEvent } from '../../../shared/notifications/mobile-notification-events'
import { teamDevice, teamDeviceIdsOf } from './team-device-ids'
import { activeTeamDirectory } from './team-directory'
import type { PaneRuntime } from './team-pane-person'
import { teamProjectMembership } from './team-project-scope'
import { maySeeNotice } from './team-session-content'

function memberOfPhone(deviceId: string): ReturnType<typeof teamProjectMembership> {
  const phone = teamDevice(deviceId)
  return phone ? teamProjectMembership({ kind: 'mobile', ...teamDeviceIdsOf(phone) }) : null
}

/** Read for every notification: what a person may open changes while their phone stays registered. */
export function mayNotifyPhone(
  deviceId: string,
  event: MobileNotificationEvent,
  runtime: PaneRuntime
): boolean {
  if (!activeTeamDirectory()) {
    return true
  }
  const member = memberOfPhone(deviceId)
  return member ? maySeeNotice(event, runtime, member) : teamDevice(deviceId) !== undefined
}

/** The number on the app's icon counts what waits in every project, so a member's phone gets none. */
export function hasWholeServerBadge(deviceId: string): boolean {
  return memberOfPhone(deviceId) === null
}
