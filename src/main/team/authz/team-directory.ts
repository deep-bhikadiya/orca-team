// Orca Team: who each paired device belongs to, kept in memory so RPC admission can check it on every
// call without waiting on the store. Devices with no link were paired by the owner (`orca pair`).
import type { TeamDeviceLink, TeamRole, TeamUser, TeamUserStatus } from '../store/team-store-types'

export type TeamDevicePrincipal =
  | { kind: 'owner-pairing' }
  | { kind: 'member'; userId: string; role: TeamRole; status: TeamUserStatus | 'device-revoked' }
  /** Team mode is on but the directory has not loaded yet: refuse rather than guess. */
  | { kind: 'unknown' }

export class TeamDirectory {
  private loaded = false
  private readonly users = new Map<string, Pick<TeamUser, 'id' | 'role' | 'status'>>()
  private readonly links = new Map<string, Pick<TeamDeviceLink, 'userId' | 'revokedAt'>>()

  replace(users: readonly TeamUser[], links: readonly TeamDeviceLink[]): void {
    this.users.clear()
    this.links.clear()
    for (const user of users) {
      this.users.set(user.id, { id: user.id, role: user.role, status: user.status })
    }
    for (const link of links) {
      this.links.set(link.deviceId, { userId: link.userId, revokedAt: link.revokedAt })
    }
    this.loaded = true
  }

  /** Records a link the moment sign-in makes it, before the next full reload. */
  noteLink(deviceId: string, user: Pick<TeamUser, 'id' | 'role' | 'status'>): void {
    this.users.set(user.id, { id: user.id, role: user.role, status: user.status })
    this.links.set(deviceId, { userId: user.id, revokedAt: null })
  }

  /** The first id with a link decides: the device itself, then the row it forked from, then its parent. */
  principalFor(deviceIds: readonly (string | undefined)[]): TeamDevicePrincipal {
    if (!this.loaded) {
      return { kind: 'unknown' }
    }
    for (const deviceId of deviceIds) {
      const link = deviceId ? this.links.get(deviceId) : undefined
      if (!link) {
        continue
      }
      const user = this.users.get(link.userId)
      if (!user) {
        return { kind: 'unknown' }
      }
      return {
        kind: 'member',
        userId: user.id,
        role: user.role,
        status: link.revokedAt !== null ? 'device-revoked' : user.status
      }
    }
    return { kind: 'owner-pairing' }
  }
}

let directory: TeamDirectory | null = null

/** Present only while team mode runs; stock Orca never creates it. */
export function activeTeamDirectory(): TeamDirectory | null {
  return directory
}

export function setActiveTeamDirectory(next: TeamDirectory | null): void {
  directory = next
}
