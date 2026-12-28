// Orca Team: phones on a team server. A phone's calls pass the same team rules as its person's computer. Here is
// what differs for phones.
import { parseExecutionHostId } from '../../../shared/execution-host/execution-host'
import type { RpcCallerScope } from '../../runtime/rpc/callers/rpc-caller-scope'
import type { RpcMethodPermission } from '../../runtime/rpc/callers/rpc-method-permission'
import type { DeviceEntry } from '../../runtime/rpc/server/pairing/device-entry'
import { teamDevice, teamDeviceIdsOf, type TeamDevice } from './team-device-ids'
import { activeTeamDirectory } from './team-directory'
import { denyTeamRpcCall } from './team-rpc-gate'

type TeamPhone = TeamDevice & Pick<DeviceEntry, 'accountPhone'>

/** What a phone does for itself only: its own route to the server and its own notifications. Orca keeps these
 *  with the calls that manage every pairing, which members may not make. */
const PHONE_SELF_METHODS: ReadonlySet<string> = new Set([
  'pairing.getEndpoints',
  'pairing.getDirectEndpoints',
  'pairing.provisionRelay',
  'notifications.registerPush',
  'notifications.testPush',
  'notifications.unregisterPush'
])

/** Returns why this phone may not use the server, or null. */
export function denyTeamPhone(phone: TeamPhone): string | null {
  const { teamDeviceIds } = teamDeviceIdsOf(phone)
  const principal = teamDeviceIds && activeTeamDirectory()?.principalFor(teamDeviceIds)
  if (!principal) {
    return null
  }
  if (principal.kind === 'owner-pairing' && phone.accountPhone) {
    // It came in through the server's own Orca account, which says nothing about whose phone it is.
    return "This team server can't tell whose phone this is. Pair it from Orca on your computer."
  }
  return denyTeamRpcCall(teamDeviceIds, '', undefined)
}

/** The role check for one call of a phone. */
export function denyTeamPhoneCall(
  teamDeviceIds: readonly (string | undefined)[] | undefined,
  methodName: string,
  permission: RpcMethodPermission | undefined
): string | null {
  return denyTeamRpcCall(
    teamDeviceIds,
    methodName,
    PHONE_SELF_METHODS.has(methodName) ? 'device-self' : permission
  )
}

/** Whether a phone's call stays on this server. Orca passes it on to any other server that this one is paired
 *  with, where it would arrive with the owner's rights: that is for the owner and admins. */
export function staysOnTeamServer(scope: RpcCallerScope): boolean {
  const ids = scope.kind === 'mobile' ? scope.teamDeviceIds : undefined
  const principal = ids && activeTeamDirectory()?.principalFor(ids)
  return (
    principal?.kind === 'unknown' || (principal?.kind === 'member' && principal.role === 'member')
  )
}

/** Why a phone that stays on this server can't make this call, or null. */
export function denyOtherServer(executionHost: unknown): string | null {
  if (executionHost === undefined) {
    return null
  }
  const target = parseExecutionHostId(typeof executionHost === 'string' ? executionHost : null)
  return target?.kind === 'local' || target?.kind === 'ssh'
    ? null
    : 'Only team admins can reach other servers through this one.'
}

/** The signed-in device behind a phone of anybody but the owner. Orca takes a phone without a computer for the
 *  server's own, with the server's view and the server as the maker of its workspaces. */
export function teammatesPhoneDevice(scope: RpcCallerScope | undefined): string | null {
  const directory = activeTeamDirectory()
  if (!directory || scope?.kind !== 'mobile') {
    return null
  }
  const ids = scope.teamDeviceIds ?? []
  const principal = directory.principalFor(ids)
  return principal.kind === 'member' && principal.role !== 'owner'
    ? directory.linkedDeviceId(ids)
    : null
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

/** A refused phone gets no notifications either. */
export function isRefusedTeamPhone(deviceId: string): boolean {
  const phone = activeTeamDirectory() ? teamDevice(deviceId) : undefined
  return phone !== undefined && denyTeamPhone(phone) !== null
}
