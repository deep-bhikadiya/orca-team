// Orca Team: users and the single-owner rule. Removed users keep their row so past actions stay
// attributed.
import { randomUUID } from 'node:crypto'
import type SyncDatabase from '../../sqlite/sync-database'
import { TeamStoreError } from './team-store-error'
import { toUser, USER_COLUMNS } from './team-store-rows'
import { inTeamTransaction } from './team-store-transaction'
import type { TeamRole, TeamUser, TeamUserStatus } from './team-store-types'
import { TEAM_ROLES, TEAM_USER_STATUSES } from './team-store-types'

export type TeamUserInput = {
  email: string
  displayName: string
  role: TeamRole
  gitName?: string | null
  gitEmail?: string | null
  passwordHash?: string | null
}

export type TeamUserProfilePatch = {
  displayName?: string
  gitName?: string | null
  gitEmail?: string | null
}

export function normalizeTeamEmail(email: string): string {
  const normalized = email.trim().toLowerCase()
  if (!/^[^\s@]+@[^\s@]+$/.test(normalized)) {
    throw new TeamStoreError('invalid_argument', 'A valid email address is required.')
  }
  return normalized
}

function requireName(name: string): string {
  const trimmed = name.trim()
  if (!trimmed) {
    throw new TeamStoreError('invalid_argument', 'A display name is required.')
  }
  return trimmed
}

function requireRole(role: string): TeamRole {
  const match = TEAM_ROLES.find((entry) => entry === role)
  if (!match) {
    throw new TeamStoreError('invalid_argument', `Unknown role ${role}.`)
  }
  return match
}

export function getUser(db: SyncDatabase, id: string): TeamUser | null {
  const row = db.prepare(`SELECT ${USER_COLUMNS} FROM users WHERE id = ?`).get(id)
  return row ? toUser(row) : null
}

export function requireUser(db: SyncDatabase, id: string): TeamUser {
  const user = getUser(db, id)
  if (!user) {
    throw new TeamStoreError('not_found', 'No such team member.')
  }
  return user
}

export function getUserByEmail(db: SyncDatabase, email: string): TeamUser | null {
  const row = db
    .prepare(`SELECT ${USER_COLUMNS} FROM users WHERE email = ?`)
    .get(normalizeTeamEmail(email))
  return row ? toUser(row) : null
}

export function getOwner(db: SyncDatabase): TeamUser | null {
  const row = db.prepare(`SELECT ${USER_COLUMNS} FROM users WHERE role = 'owner'`).get()
  return row ? toUser(row) : null
}

export function listUsers(db: SyncDatabase, includeRemoved = false): TeamUser[] {
  const where = includeRemoved ? '' : "WHERE status <> 'removed'"
  return db
    .prepare(`SELECT ${USER_COLUMNS} FROM users ${where} ORDER BY created_at, id`)
    .all()
    .map(toUser)
}

export function getPasswordHash(db: SyncDatabase, id: string): string | null {
  const value = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(id)?.password_hash
  return typeof value === 'string' ? value : null
}

export function createUser(db: SyncDatabase, input: TeamUserInput, now: number): TeamUser {
  const email = normalizeTeamEmail(input.email)
  const role = requireRole(input.role)
  const displayName = requireName(input.displayName)
  return inTeamTransaction(db, () => {
    if (role === 'owner' && getOwner(db)) {
      throw new TeamStoreError('owner_exists', 'The team already has an owner.')
    }
    if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(email)) {
      throw new TeamStoreError('email_taken', 'That email already belongs to a team member.')
    }
    const id = randomUUID()
    db.prepare(
      `INSERT INTO users (id, email, display_name, git_name, git_email, role, status, password_hash, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?, ?)`
    ).run(
      id,
      email,
      displayName,
      input.gitName ?? null,
      input.gitEmail ?? null,
      role,
      input.passwordHash ?? null,
      now,
      now
    )
    return requireUser(db, id)
  })
}

export function updateUserProfile(
  db: SyncDatabase,
  id: string,
  patch: TeamUserProfilePatch,
  now: number
): TeamUser {
  return inTeamTransaction(db, () => {
    const user = requireUser(db, id)
    db.prepare(
      'UPDATE users SET display_name = ?, git_name = ?, git_email = ?, updated_at = ? WHERE id = ?'
    ).run(
      patch.displayName === undefined ? user.displayName : requireName(patch.displayName),
      patch.gitName === undefined ? user.gitName : patch.gitName,
      patch.gitEmail === undefined ? user.gitEmail : patch.gitEmail,
      now,
      id
    )
    return requireUser(db, id)
  })
}

export function setPasswordHash(
  db: SyncDatabase,
  id: string,
  passwordHash: string | null,
  now: number
): void {
  requireUser(db, id)
  db.prepare('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?').run(
    passwordHash,
    now,
    id
  )
}

export function recordSignIn(db: SyncDatabase, id: string, now: number): void {
  db.prepare('UPDATE users SET last_sign_in_at = ? WHERE id = ?').run(now, id)
}

export function setUserRole(
  db: SyncDatabase,
  id: string,
  role: Exclude<TeamRole, 'owner'>,
  now: number
): TeamUser {
  if (requireRole(role) === 'owner') {
    throw new TeamStoreError('invalid_argument', 'Use an ownership transfer to make an owner.')
  }
  return inTeamTransaction(db, () => {
    if (requireUser(db, id).role === 'owner') {
      throw new TeamStoreError('owner_protected', "The owner's role changes only by a transfer.")
    }
    db.prepare('UPDATE users SET role = ?, updated_at = ? WHERE id = ?').run(role, now, id)
    return requireUser(db, id)
  })
}

/** Ends every way a user is signed in: sessions and linked devices. */
export function revokeUserAccess(
  db: SyncDatabase,
  id: string,
  actorId: string | null,
  reason: string,
  now: number
): void {
  db.prepare(
    `UPDATE auth_sessions SET revoked_at = ?, revoked_by = ?, revoke_reason = ?
     WHERE user_id = ? AND revoked_at IS NULL`
  ).run(now, actorId, reason, id)
  db.prepare('UPDATE device_links SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL').run(
    now,
    id
  )
}

export function setUserStatus(
  db: SyncDatabase,
  id: string,
  status: TeamUserStatus,
  actorId: string | null,
  now: number
): TeamUser {
  if (!TEAM_USER_STATUSES.includes(status)) {
    throw new TeamStoreError('invalid_argument', `Unknown status ${status}.`)
  }
  return inTeamTransaction(db, () => {
    if (requireUser(db, id).role === 'owner') {
      throw new TeamStoreError('owner_protected', 'The owner cannot be suspended or removed.')
    }
    db.prepare('UPDATE users SET status = ?, updated_at = ? WHERE id = ?').run(status, now, id)
    if (status !== 'active') {
      revokeUserAccess(db, id, actorId, status, now)
    }
    if (status === 'removed') {
      db.prepare('UPDATE users SET password_hash = NULL WHERE id = ?').run(id)
      db.prepare('DELETE FROM project_access WHERE user_id = ?').run(id)
      db.prepare('DELETE FROM session_access WHERE user_id = ?').run(id)
    }
    return requireUser(db, id)
  })
}

/** Signs the user out everywhere, and clears their password unless a new one is given. */
export function resetUserAccess(
  db: SyncDatabase,
  id: string,
  actorId: string | null,
  now: number,
  passwordHash: string | null = null
): TeamUser {
  return inTeamTransaction(db, () => {
    requireUser(db, id)
    revokeUserAccess(db, id, actorId, 'reset', now)
    setPasswordHash(db, id, passwordHash, now)
    return requireUser(db, id)
  })
}

/** Swaps the password a person just proved they know and ends their sign-ins and devices, all but
 *  `keepDeviceId`. Names the devices it ended. */
export function changePassword(
  db: SyncDatabase,
  id: string,
  change: { fromHash: string; toHash: string; keepDeviceId: string | null },
  now: number
): string[] {
  return inTeamTransaction(db, () => {
    // An admin may have reset them since the check: that must not be undone here.
    if (getPasswordHash(db, id) !== change.fromHash) {
      throw new TeamStoreError('invalid_argument', 'Your password was changed somewhere else.')
    }
    setPasswordHash(db, id, change.toHash, now)
    db.prepare(
      `UPDATE auth_sessions SET revoked_at = ?, revoked_by = ?, revoke_reason = 'password changed'
       WHERE user_id = ? AND revoked_at IS NULL AND device_id IS NOT ?`
    ).run(now, id, id, change.keepDeviceId)
    const ended = db
      .prepare(
        'SELECT device_id FROM device_links WHERE user_id = ? AND revoked_at IS NULL AND device_id IS NOT ?'
      )
      .all(id, change.keepDeviceId)
      .map((row) => String(row.device_id))
    db.prepare(
      'UPDATE device_links SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL AND device_id IS NOT ?'
    ).run(now, id, change.keepDeviceId)
    return ended
  })
}

/** Hands the owner role to an active member; the old owner becomes an admin. */
export function transferOwnership(
  db: SyncDatabase,
  fromId: string,
  toId: string,
  now: number
): TeamUser {
  return inTeamTransaction(db, () => {
    if (requireUser(db, fromId).role !== 'owner') {
      throw new TeamStoreError('invalid_argument', 'Only the owner can hand over ownership.')
    }
    const next = requireUser(db, toId)
    if (next.status !== 'active' || next.id === fromId) {
      throw new TeamStoreError('invalid_argument', 'Ownership goes to another active member.')
    }
    db.prepare("UPDATE users SET role = 'admin', updated_at = ? WHERE id = ?").run(now, fromId)
    db.prepare("UPDATE users SET role = 'owner', updated_at = ? WHERE id = ?").run(now, toId)
    return requireUser(db, toId)
  })
}
