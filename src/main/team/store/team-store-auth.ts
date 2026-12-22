// Orca Team: invites, sign-in sessions and device links. Tokens arrive already hashed; the store never
// sees a raw token.
import { randomUUID } from 'node:crypto'
import type SyncDatabase from '../../sqlite/sync-database'
import { TeamStoreError } from './team-store-error'
import { userHasPermission } from './team-store-grants'
import {
  INVITE_COLUMNS,
  SESSION_COLUMNS,
  toAuthSession,
  toDeviceLink,
  toInvite
} from './team-store-rows'
import { inTeamTransaction } from './team-store-transaction'
import type {
  TeamAuthSession,
  TeamClientKind,
  TeamDeviceLink,
  TeamInvite,
  TeamRole,
  TeamUser
} from './team-store-types'
import { TEAM_CLIENT_KINDS } from './team-store-types'
import { createUser, getUserByEmail, normalizeTeamEmail, requireUser } from './team-store-users'

export type TeamInviteInput = {
  tokenHash: string
  role: Exclude<TeamRole, 'owner'>
  createdBy: string
  expiresAt: number
  email?: string | null
}

export type TeamInviteRedemption = {
  tokenHash: string
  email: string
  displayName: string
  passwordHash?: string | null
  gitName?: string | null
  gitEmail?: string | null
}

export type TeamSessionInput = {
  tokenHash: string
  userId: string
  clientKind: TeamClientKind
  expiresAt: number
  deviceId?: string | null
  label?: string | null
}

function requireHash(hash: string): string {
  if (typeof hash !== 'string' || hash.length < 16) {
    throw new TeamStoreError('invalid_argument', 'A token hash is required.')
  }
  return hash
}

export function createInvite(db: SyncDatabase, input: TeamInviteInput, now: number): TeamInvite {
  if (input.role !== 'admin' && input.role !== 'member') {
    throw new TeamStoreError('invalid_argument', 'Invites grant admin or member.')
  }
  if (!(input.expiresAt > now)) {
    throw new TeamStoreError('invalid_argument', 'An invite must expire in the future.')
  }
  requireUser(db, input.createdBy)
  const id = randomUUID()
  db.prepare(
    `INSERT INTO invites (id, token_hash, email, role, created_by, created_at, expires_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    requireHash(input.tokenHash),
    input.email ? normalizeTeamEmail(input.email) : null,
    input.role,
    input.createdBy,
    now,
    input.expiresAt
  )
  return getInvite(db, id)!
}

export function getInvite(db: SyncDatabase, id: string): TeamInvite | null {
  const row = db.prepare(`SELECT ${INVITE_COLUMNS} FROM invites WHERE id = ?`).get(id)
  return row ? toInvite(row) : null
}

export function findInviteByTokenHash(db: SyncDatabase, tokenHash: string): TeamInvite | null {
  const row = db
    .prepare(`SELECT ${INVITE_COLUMNS} FROM invites WHERE token_hash = ?`)
    .get(tokenHash)
  return row ? toInvite(row) : null
}

export function listInvites(db: SyncDatabase, includeClosed = false): TeamInvite[] {
  const where = includeClosed ? '' : 'WHERE redeemed_at IS NULL AND revoked_at IS NULL'
  return db
    .prepare(`SELECT ${INVITE_COLUMNS} FROM invites ${where} ORDER BY created_at DESC, id`)
    .all()
    .map(toInvite)
}

export function revokeInvite(db: SyncDatabase, id: string, now: number): void {
  db.prepare('UPDATE invites SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL').run(now, id)
}

/** Uses an invite once: creates the member, or brings a removed one back, with the invite's role. */
export function redeemInvite(
  db: SyncDatabase,
  redemption: TeamInviteRedemption,
  now: number
): TeamUser {
  return inTeamTransaction(db, () => {
    const invite = findInviteByTokenHash(db, requireHash(redemption.tokenHash))
    if (!invite || invite.redeemedAt !== null || invite.revokedAt !== null) {
      throw new TeamStoreError('invite_unusable', 'This invite was already used or revoked.')
    }
    if (invite.expiresAt <= now) {
      throw new TeamStoreError('invite_unusable', 'This invite has expired.')
    }
    const email = normalizeTeamEmail(redemption.email)
    if (invite.email !== null && invite.email !== email) {
      throw new TeamStoreError('invite_unusable', 'This invite is for a different email address.')
    }
    const existing = getUserByEmail(db, email)
    let user: TeamUser
    if (existing && existing.status === 'removed') {
      db.prepare(
        `UPDATE users SET status = 'active', role = ?, display_name = ?, password_hash = ?, updated_at = ?
         WHERE id = ?`
      ).run(
        invite.role,
        redemption.displayName.trim() || existing.displayName,
        redemption.passwordHash ?? null,
        now,
        existing.id
      )
      user = requireUser(db, existing.id)
    } else if (
      existing &&
      existing.status === 'active' &&
      !existing.hasPassword &&
      invite.email === email &&
      // Anyone allowed to invite can name this email, but only a reset may hand the account over.
      userHasPermission(db, invite.createdBy, 'members.manage')
    ) {
      // An admin reset this person's access: the invite bound to their email sets a new password.
      db.prepare('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?').run(
        redemption.passwordHash ?? null,
        now,
        existing.id
      )
      user = requireUser(db, existing.id)
    } else {
      user = createUser(
        db,
        {
          email,
          displayName: redemption.displayName,
          role: invite.role,
          passwordHash: redemption.passwordHash ?? null,
          gitName: redemption.gitName ?? null,
          gitEmail: redemption.gitEmail ?? null
        },
        now
      )
    }
    db.prepare('UPDATE invites SET redeemed_by = ?, redeemed_at = ? WHERE id = ?').run(
      user.id,
      now,
      invite.id
    )
    return user
  })
}

export function createSession(
  db: SyncDatabase,
  input: TeamSessionInput,
  now: number
): TeamAuthSession {
  if (!TEAM_CLIENT_KINDS.includes(input.clientKind)) {
    throw new TeamStoreError('invalid_argument', `Unknown client kind ${input.clientKind}.`)
  }
  if (!(input.expiresAt > now)) {
    throw new TeamStoreError('invalid_argument', 'A session must expire in the future.')
  }
  if (requireUser(db, input.userId).status !== 'active') {
    throw new TeamStoreError('invalid_argument', 'Only active members can sign in.')
  }
  const id = randomUUID()
  db.prepare(
    `INSERT INTO auth_sessions (id, token_hash, user_id, device_id, client_kind, label, created_at, last_seen_at, expires_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    requireHash(input.tokenHash),
    input.userId,
    input.deviceId ?? null,
    input.clientKind,
    input.label ?? null,
    now,
    now,
    input.expiresAt
  )
  return getSession(db, id)!
}

export function getSession(db: SyncDatabase, id: string): TeamAuthSession | null {
  const row = db.prepare(`SELECT ${SESSION_COLUMNS} FROM auth_sessions WHERE id = ?`).get(id)
  return row ? toAuthSession(row) : null
}

/** The live session for a token: not revoked, not expired, and its user still active. */
export function findActiveSession(
  db: SyncDatabase,
  tokenHash: string,
  now: number
): TeamAuthSession | null {
  const row = db
    .prepare(
      `SELECT ${SESSION_COLUMNS.split(', ')
        .map((column) => `s.${column}`)
        .join(', ')}
       FROM auth_sessions s JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ? AND s.revoked_at IS NULL AND s.expires_at > ? AND u.status = 'active'`
    )
    .get(tokenHash, now)
  return row ? toAuthSession(row) : null
}

export function touchSession(db: SyncDatabase, id: string, now: number): void {
  db.prepare('UPDATE auth_sessions SET last_seen_at = ? WHERE id = ? AND last_seen_at < ?').run(
    now,
    id,
    now
  )
}

export function revokeSession(
  db: SyncDatabase,
  id: string,
  actorId: string | null,
  reason: string,
  now: number
): void {
  db.prepare(
    `UPDATE auth_sessions SET revoked_at = ?, revoked_by = ?, revoke_reason = ?
     WHERE id = ? AND revoked_at IS NULL`
  ).run(now, actorId, reason, id)
}

export function listSessions(
  db: SyncDatabase,
  userId: string | null,
  now: number,
  includeEnded = false
): TeamAuthSession[] {
  const filters = [
    ...(userId === null ? [] : ['user_id = ?']),
    ...(includeEnded ? [] : ['revoked_at IS NULL', 'expires_at > ?'])
  ]
  const params = [...(userId === null ? [] : [userId]), ...(includeEnded ? [] : [now])]
  const where = filters.length ? `WHERE ${filters.join(' AND ')}` : ''
  return db
    .prepare(`SELECT ${SESSION_COLUMNS} FROM auth_sessions ${where} ORDER BY last_seen_at DESC, id`)
    .all(...params)
    .map(toAuthSession)
}

/** Links an Orca device to a user; relinking a device moves it to the new user. */
export function linkDevice(
  db: SyncDatabase,
  input: { deviceId: string; userId: string; label?: string | null; linkedBy?: string | null },
  now: number
): TeamDeviceLink {
  if (!input.deviceId) {
    throw new TeamStoreError('invalid_argument', 'A device id is required.')
  }
  requireUser(db, input.userId)
  db.prepare(
    `INSERT INTO device_links (device_id, user_id, label, linked_at, linked_by) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(device_id) DO UPDATE SET user_id = excluded.user_id, label = excluded.label,
       linked_at = excluded.linked_at, linked_by = excluded.linked_by, revoked_at = NULL`
  ).run(input.deviceId, input.userId, input.label ?? null, now, input.linkedBy ?? null)
  return getDeviceLink(db, input.deviceId)!
}

export function getDeviceLink(db: SyncDatabase, deviceId: string): TeamDeviceLink | null {
  const row = db.prepare('SELECT * FROM device_links WHERE device_id = ?').get(deviceId)
  return row ? toDeviceLink(row) : null
}

/** The active user a device acts as, or null when unlinked, revoked or the user is not active. */
export function userIdForDevice(db: SyncDatabase, deviceId: string): string | null {
  const value = db
    .prepare(
      `SELECT d.user_id FROM device_links d JOIN users u ON u.id = d.user_id
       WHERE d.device_id = ? AND d.revoked_at IS NULL AND u.status = 'active'`
    )
    .get(deviceId)?.user_id
  return typeof value === 'string' ? value : null
}

export function revokeDevice(db: SyncDatabase, deviceId: string, now: number): void {
  db.prepare(
    'UPDATE device_links SET revoked_at = ? WHERE device_id = ? AND revoked_at IS NULL'
  ).run(now, deviceId)
}

export function listDevices(db: SyncDatabase, userId: string | null = null): TeamDeviceLink[] {
  const rows =
    userId === null
      ? db.prepare('SELECT * FROM device_links ORDER BY linked_at DESC').all()
      : db
          .prepare('SELECT * FROM device_links WHERE user_id = ? ORDER BY linked_at DESC')
          .all(userId)
  return rows.map(toDeviceLink)
}
