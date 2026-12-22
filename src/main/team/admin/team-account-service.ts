// Orca Team: what a signed-in person does to their own account.
import type { TeamStoreRemote } from '../store/team-store-ops'
import type { TeamUser } from '../store/team-store-types'
import { hashTeamPassword, verifyTeamPassword } from '../auth/team-secrets'
import type { TeamSignInThrottle } from '../http/team-sign-in-throttle'

export type TeamAccountDeps = {
  store: TeamStoreRemote
  /** The one sign-in uses, so guesses here and there count together. */
  throttle: TeamSignInThrottle
  /** Revokes Orca's own pairing row for a device, which also closes its open connections. */
  revokeDevice: (deviceId: string) => void
  reloadDirectory: () => void
}

export class TeamAccountService {
  constructor(private readonly deps: TeamAccountDeps) {}

  /** Sets a new password and signs the person out everywhere except on `keepDeviceId`. */
  async changePassword(
    actor: TeamUser,
    input: { currentPassword: string; newPassword: string },
    keepDeviceId: string | null
  ): Promise<void> {
    const { store, throttle } = this.deps
    const keys = [`email:${actor.email}`]
    if (throttle.isBlocked(keys)) {
      throw new Error('Too many attempts. Try again in 15 minutes.')
    }
    // Counted before the check, so guesses sent at the same time can't pass the limit together.
    throttle.recordFailure(keys)
    const currentHash = await store.getPasswordHash(actor.id)
    if (!(await verifyTeamPassword(input.currentPassword, currentHash)) || !currentHash) {
      await store.appendAudit({
        actorUserId: actor.id,
        action: 'account.password.refused',
        targetType: 'user',
        targetId: actor.id
      })
      throw new Error('That is not your current password.')
    }
    throttle.clear(keys)
    const nextHash = await hashTeamPassword(input.newPassword)
    const ended = await store.changePassword(actor.id, currentHash, nextHash, keepDeviceId)
    ended.forEach((deviceId) => this.deps.revokeDevice(deviceId))
    this.deps.reloadDirectory()
    await store.appendAudit({
      actorUserId: actor.id,
      action: 'account.password.changed',
      targetType: 'user',
      targetId: actor.id
    })
  }
}
