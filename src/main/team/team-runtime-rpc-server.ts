// Orca Team: Orca's RPC server plus the one pairing action team administration needs.
import { OrcaRuntimeRpcServer } from '../runtime/rpc/server/runtime-rpc'

export class TeamRuntimeRpcServer extends OrcaRuntimeRpcServer {
  /** Revokes a device the way the owner's Remote Orca Servers list does, closing its connections. */
  revokeTeamDevice(deviceId: string): void {
    const { status } = this.ownerPairingAdmin().revokeDevice(deviceId)
    if (status === 'cleanup_failed') {
      console.warn(`[team] could not revoke device ${deviceId}`)
    }
  }
}
