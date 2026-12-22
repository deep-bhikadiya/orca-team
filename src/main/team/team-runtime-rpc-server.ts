// Orca Team: Orca's RPC server plus the connection actions team administration needs.
import { activeTeamDirectory } from './authz/team-directory'
import { OrcaRuntimeRpcServer } from '../runtime/rpc/server/runtime-rpc'
import { isExpiredPairingOffer } from '../runtime/rpc/server/pairing/device-entry'
import type { TeamPairedDevice } from './admin/team-paired-devices'

export class TeamRuntimeRpcServer extends OrcaRuntimeRpcServer {
  /** The devices the owner's Remote Orca Servers list shows, less the sign-in links nobody used in time. */
  listTeamPairedDevices(): TeamPairedDevice[] {
    const now = Date.now()
    const entries = new Map(
      this.readPairingDevices()
        .filter((device) => !isExpiredPairingOffer(device, now))
        .map((device) => [device.deviceId, device])
    )
    return this.ownerPairingAdmin()
      .listDevices()
      .devices.flatMap((device) => {
        const entry = entries.get(device.deviceId)
        return entry ? [{ ...device, forkedFrom: entry.forkedFrom }] : []
      })
  }

  /** Revokes a device the way the owner's Remote Orca Servers list does, closing its connections. */
  revokeTeamDevice(deviceId: string): void {
    const { status } = this.ownerPairingAdmin().revokeDevice(deviceId)
    if (status === 'cleanup_failed') {
      console.warn(`[team] could not revoke device ${deviceId}`)
    }
  }

  /** Drops these people's open connections; their apps reconnect at once with the access they have now. */
  reconnectTeamMembers(userIds: readonly string[]): void {
    const directory = activeTeamDirectory()
    this.mobileSocketWiring?.closeSockets(({ device }) => {
      const principal = directory?.principalForDevice(device.deviceId)
      return principal?.kind === 'member' && userIds.includes(principal.userId)
    })
  }
}
