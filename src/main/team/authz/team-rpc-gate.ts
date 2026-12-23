// Orca Team: the role check every paired-device RPC passes before Orca's own per-method check.
import { teamAccessEndedMessage } from '../../../shared/team/team-access'
import type { RpcMethodPermission } from '../../runtime/rpc/callers/rpc-method-permission'
import { activeTeamDirectory } from './team-directory'
import { changesSharedSetup } from './team-shared-setup'

/** Members work in projects, terminals and agents, and manage only their own device credential. */
const MEMBER_PERMISSIONS: ReadonlySet<RpcMethodPermission> = new Set(['workspace', 'device-self'])

/** Returns a refusal for a team member's call, or null to let Orca's usual checks decide. */
export function denyTeamRpcCall(
  deviceIds: readonly (string | undefined)[] | undefined,
  methodName: string,
  permission: RpcMethodPermission | undefined
): string | null {
  const directory = activeTeamDirectory()
  if (!directory || !deviceIds) {
    return null
  }
  const principal = directory.principalFor(deviceIds)
  if (principal.kind === 'owner-pairing') {
    return null
  }
  if (principal.kind === 'unknown') {
    return 'The team server is still loading its members. Try again in a moment.'
  }
  if (principal.status !== 'active') {
    return teamAccessEndedMessage(principal.status)
  }
  if (
    principal.role === 'member' &&
    ((permission !== undefined && !MEMBER_PERMISSIONS.has(permission)) ||
      changesSharedSetup(methodName))
  ) {
    return `Only team admins can do this (${methodName}).`
  }
  return null
}

/** What members see and do is kept to their projects only on computers and in browsers, so their phones
 *  are refused. The owner's and admins' phones may open everything, as they may. */
export function denyTeamPhoneCall(deviceIds: readonly string[] | undefined): string | null {
  const directory = activeTeamDirectory()
  if (!directory) {
    return null
  }
  const principal = directory.principalFor(deviceIds ?? [])
  if (principal.kind === 'member' && principal.status === 'active' && principal.role === 'member') {
    return "Phones of team members can't use this server yet. Open it on a computer or in a browser."
  }
  return denyTeamRpcCall(deviceIds ?? [], '', undefined)
}
