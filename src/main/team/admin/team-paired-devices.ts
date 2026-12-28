// Orca Team: Orca's pairing rows as the devices people sign in on, and who may end one.
import type { PairingDeviceSummary } from '../../../shared/remote-runtime/pairing/pairing-device-admin-contract'
import type { TeamRole, TeamUser } from '../store/team-store-types'

/** A row of Orca's pairing list. A browser or app that signs in forks its own row from the sign-in's. */
export type TeamPairedDevice = PairingDeviceSummary & {
  forkedFrom?: string
  /** The computer that passes a phone's calls on. */
  relayedBy?: string
  /** The device itself, then every device it came from. */
  cameFrom?: readonly string[]
}

/** The sign-in a device lives by: its own, or that of the browser that let a phone in. */
export function signInOf<T extends { deviceId: string }>(
  device: TeamPairedDevice,
  links: ReadonlyMap<string, T>
): T | undefined {
  const linked = [device.deviceId, ...(device.cameFrom ?? [])].find((id) => links.has(id))
  return linked === undefined ? undefined : links.get(linked)
}

/** Admins never cut the owner off; a device with no person was paired by the owner and acts as them. */
export function mayEndDevice(
  actor: TeamUser,
  userId: string | undefined,
  role: TeamRole | undefined
): boolean {
  return userId === actor.id || actor.role === 'owner' || (userId !== undefined && role !== 'owner')
}

/** One row per sign-in, named and last seen as its newest fork: the rows people would call a device. A phone
 *  that comes through somebody's computer is left out: that computer lists it, and would let it in again. */
export function signedInDevices(paired: readonly TeamPairedDevice[]): TeamPairedDevice[] {
  const rows = new Map(paired.map((device) => [device.deviceId, device]))
  const parentOf = (device: TeamPairedDevice): TeamPairedDevice | undefined =>
    device.forkedFrom ? rows.get(device.forkedFrom) : undefined
  const rootOf = (device: TeamPairedDevice): TeamPairedDevice => {
    const parent = parentOf(device)
    return parent ? rootOf(parent) : device
  }
  const newest = new Map<string, TeamPairedDevice>()
  for (const device of paired) {
    const { deviceId } = rootOf(device)
    if ((device.lastSeenAt ?? 0) >= (newest.get(deviceId)?.lastSeenAt ?? 0)) {
      newest.set(deviceId, device)
    }
  }
  return paired
    .filter((device) => !device.relayedBy && !parentOf(device))
    .map((root) => {
      const latest = newest.get(root.deviceId) ?? root
      return { ...root, name: latest.name, lastSeenAt: latest.lastSeenAt }
    })
}
