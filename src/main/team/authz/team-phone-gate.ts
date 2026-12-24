// Orca Team: phones on a team server. What members see and do is kept to their projects only on
// computers and in browsers, so their phones are refused; the owner's and admins' phones are not.
import { teamDevice, teamDeviceIdsOf, type TeamDevice } from './team-device-ids'
import { activeTeamDirectory } from './team-directory'
import { denyTeamRpcCall } from './team-rpc-gate'

/** Returns why this phone may not use the server, or null. */
export function denyTeamPhone(phone: TeamDevice): string | null {
  const { teamDeviceIds } = teamDeviceIdsOf(phone)
  const principal = teamDeviceIds && activeTeamDirectory()?.principalFor(teamDeviceIds)
  if (!principal) {
    return null
  }
  if (principal.kind === 'member' && principal.status === 'active' && principal.role === 'member') {
    return "Phones of team members can't use this server yet. Open it on a computer or in a browser."
  }
  return denyTeamRpcCall(teamDeviceIds, '', undefined)
}

/** Whether this computer may open the workspace of somebody an agent is shared with. Orca takes every computer
 *  for its owner's there, and lets it see that workspace as the owner does. */
export function maySeeSharedAgents(computer: TeamDevice): boolean {
  const { teamDeviceIds } = teamDeviceIdsOf(computer)
  const principal = teamDeviceIds && activeTeamDirectory()?.principalFor(teamDeviceIds)
  return (
    !principal ||
    principal.kind === 'owner-pairing' ||
    (principal.kind === 'member' && principal.status === 'active' && principal.role !== 'member')
  )
}

/** A refused phone gets no notifications either: they tell about every project. */
export function isRefusedTeamPhone(deviceId: string): boolean {
  const phone = activeTeamDirectory() ? teamDevice(deviceId) : undefined
  return phone !== undefined && denyTeamPhone(phone) !== null
}
