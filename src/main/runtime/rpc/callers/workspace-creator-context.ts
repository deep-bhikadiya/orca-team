import type { WorkspaceCreatorProvenance } from '../../../../shared/worktree/types'
import { teammatesPhoneDevice } from '../../../team/authz/team-phone-gate'
import type { RpcContext } from '../core'

export function resolveRpcWorkspaceCreatorProvenance(
  context: Pick<
    RpcContext,
    | 'pairedDeviceId'
    | 'pairedDeviceParentId'
    | 'clientId'
    | 'clientKind'
    | 'connectionId'
    | 'callerScope'
  >
): WorkspaceCreatorProvenance {
  if (context.pairedDeviceId) {
    if (context.clientKind !== 'mobile') {
      return { kind: 'paired-device', deviceId: context.pairedDeviceId }
    }
    // Why the owner, not the phone: a phone acts for whoever paired it, so its rows are theirs.
    const owner = context.pairedDeviceParentId ?? teammatesPhoneDevice(context.callerScope)
    return owner ? { kind: 'paired-device', deviceId: owner } : { kind: 'host' }
  }
  if (context.clientId || context.clientKind || context.connectionId) {
    throw new Error('authenticated_device_identity_missing')
  }
  return { kind: 'host' }
}
