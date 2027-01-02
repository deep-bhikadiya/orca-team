// Orca Team: which notifications reach a phone while Orca is closed on it. One quotes an agent and names its
// project, so a member's phone gets it only when that person may open the session it is about.
import type { MobileNotificationEvent } from '../../../shared/notifications/mobile-notification-events'
import type { RpcCallerScope } from '../../runtime/rpc/callers/rpc-caller-scope'
import { isNoticeFor } from '../bots/team-bot-news'
import { teamDevice, teamDeviceIdsOf } from './team-device-ids'
import { activeTeamDirectory } from './team-directory'
import type { PaneRuntime } from './team-pane-person'
import { teamProjectMembership } from './team-project-scope'
import { maySeeNotice } from './team-session-content'

/** Read for every notification: what a person may open changes while their phone stays registered. */
export function mayNotifyPhone(
  deviceId: string,
  event: MobileNotificationEvent,
  runtime: PaneRuntime
): boolean {
  if (!activeTeamDirectory()) {
    return true
  }
  const phone = teamDevice(deviceId)
  if (!phone) {
    return false
  }
  const scope: RpcCallerScope = { kind: 'mobile', ...teamDeviceIdsOf(phone) }
  const member = teamProjectMembership(scope)
  return member ? maySeeNotice(event, runtime, member) : isNoticeFor(event, scope)
}
