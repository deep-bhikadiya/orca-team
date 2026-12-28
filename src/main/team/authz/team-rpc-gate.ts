// Orca Team: the role check every paired-device RPC passes before Orca's own per-method check.
import { teamAccessEndedMessage } from '../../../shared/team/team-access'
import type { RpcMethodPermission } from '../../runtime/rpc/callers/rpc-method-permission'
import { activeTeamDirectory } from './team-directory'
import { changesSharedSetup } from './team-shared-setup'

/** Members work in projects, terminals and agents, and manage only their own device credential. */
const MEMBER_PERMISSIONS: ReadonlySet<RpcMethodPermission> = new Set(['workspace', 'device-self'])

const STILL_LOADING = 'The team server is still loading its members. Try again in a moment.'

/** Apps take 'forbidden' as final and stop asking. This one passes, and installed versions ask again after its code. */
export const teamRefusalCode = (refusal: string): 'forbidden' | 'runtime_unavailable' =>
  refusal === STILL_LOADING ? 'runtime_unavailable' : 'forbidden'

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
    return STILL_LOADING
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
