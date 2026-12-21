// Orca Team: SQLite rows to store records. Columns are checked here so a bad row fails loudly.
import type { SqliteRow } from '../../sqlite/sqlite-statement'
import type {
  TeamAuditEntry,
  TeamAuthSession,
  TeamClientKind,
  TeamDeviceLink,
  TeamInvite,
  TeamProjectAccess,
  TeamProjectAccessLevel,
  TeamRole,
  TeamSessionAccess,
  TeamSessionAccessLevel,
  TeamSetting,
  TeamUser,
  TeamUserStatus
} from './team-store-types'
import {
  TEAM_CLIENT_KINDS,
  TEAM_PROJECT_ACCESS_LEVELS,
  TEAM_ROLES,
  TEAM_SESSION_ACCESS_LEVELS,
  TEAM_USER_STATUSES
} from './team-store-types'

function text(row: SqliteRow, column: string): string {
  const value = row[column]
  if (typeof value !== 'string') {
    throw new Error(`team store: ${column} is not text`)
  }
  return value
}

function optionalText(row: SqliteRow, column: string): string | null {
  const value = row[column]
  return value === null || value === undefined ? null : text(row, column)
}

function integer(row: SqliteRow, column: string): number {
  const value = row[column]
  if (typeof value !== 'number') {
    throw new Error(`team store: ${column} is not an integer`)
  }
  return value
}

function optionalInteger(row: SqliteRow, column: string): number | null {
  const value = row[column]
  return value === null || value === undefined ? null : integer(row, column)
}

function oneOf<T extends string>(row: SqliteRow, column: string, allowed: readonly T[]): T {
  const value = text(row, column)
  const match = allowed.find((entry) => entry === value)
  if (match === undefined) {
    throw new Error(`team store: ${column} has unknown value ${value}`)
  }
  return match
}

function json(value: string | null): unknown {
  return value === null ? null : JSON.parse(value)
}

export const USER_COLUMNS =
  'id, email, display_name, git_name, git_email, role, status, password_hash IS NOT NULL AS has_password, created_at, updated_at, last_sign_in_at'

export function toUser(row: SqliteRow): TeamUser {
  return {
    id: text(row, 'id'),
    email: text(row, 'email'),
    displayName: text(row, 'display_name'),
    gitName: optionalText(row, 'git_name'),
    gitEmail: optionalText(row, 'git_email'),
    role: oneOf<TeamRole>(row, 'role', TEAM_ROLES),
    status: oneOf<TeamUserStatus>(row, 'status', TEAM_USER_STATUSES),
    hasPassword: integer(row, 'has_password') === 1,
    createdAt: integer(row, 'created_at'),
    updatedAt: integer(row, 'updated_at'),
    lastSignInAt: optionalInteger(row, 'last_sign_in_at')
  }
}

export const INVITE_COLUMNS =
  'id, email, role, created_by, created_at, expires_at, redeemed_by, redeemed_at, revoked_at'

export function toInvite(row: SqliteRow): TeamInvite {
  return {
    id: text(row, 'id'),
    email: optionalText(row, 'email'),
    role: oneOf(row, 'role', ['admin', 'member'] as const),
    createdBy: text(row, 'created_by'),
    createdAt: integer(row, 'created_at'),
    expiresAt: integer(row, 'expires_at'),
    redeemedBy: optionalText(row, 'redeemed_by'),
    redeemedAt: optionalInteger(row, 'redeemed_at'),
    revokedAt: optionalInteger(row, 'revoked_at')
  }
}

export const SESSION_COLUMNS =
  'id, user_id, device_id, client_kind, label, created_at, last_seen_at, expires_at, revoked_at, revoked_by, revoke_reason'

export function toAuthSession(row: SqliteRow): TeamAuthSession {
  return {
    id: text(row, 'id'),
    userId: text(row, 'user_id'),
    deviceId: optionalText(row, 'device_id'),
    clientKind: oneOf<TeamClientKind>(row, 'client_kind', TEAM_CLIENT_KINDS),
    label: optionalText(row, 'label'),
    createdAt: integer(row, 'created_at'),
    lastSeenAt: integer(row, 'last_seen_at'),
    expiresAt: integer(row, 'expires_at'),
    revokedAt: optionalInteger(row, 'revoked_at'),
    revokedBy: optionalText(row, 'revoked_by'),
    revokeReason: optionalText(row, 'revoke_reason')
  }
}

export function toDeviceLink(row: SqliteRow): TeamDeviceLink {
  return {
    deviceId: text(row, 'device_id'),
    userId: text(row, 'user_id'),
    label: optionalText(row, 'label'),
    linkedAt: integer(row, 'linked_at'),
    linkedBy: optionalText(row, 'linked_by'),
    revokedAt: optionalInteger(row, 'revoked_at')
  }
}

export function toProjectAccess(row: SqliteRow): TeamProjectAccess {
  return {
    userId: text(row, 'user_id'),
    projectId: text(row, 'project_id'),
    level: oneOf<TeamProjectAccessLevel>(row, 'level', TEAM_PROJECT_ACCESS_LEVELS),
    grantedBy: optionalText(row, 'granted_by'),
    grantedAt: integer(row, 'granted_at')
  }
}

export function toSessionAccess(row: SqliteRow): TeamSessionAccess {
  return {
    userId: text(row, 'user_id'),
    agentSessionId: text(row, 'agent_session_id'),
    level: oneOf<TeamSessionAccessLevel>(row, 'level', TEAM_SESSION_ACCESS_LEVELS),
    grantedBy: optionalText(row, 'granted_by'),
    grantedAt: integer(row, 'granted_at')
  }
}

export function toSetting(row: SqliteRow): TeamSetting {
  return {
    key: text(row, 'key'),
    value: json(text(row, 'value')),
    updatedAt: integer(row, 'updated_at'),
    updatedBy: optionalText(row, 'updated_by')
  }
}

export function toAuditEntry(row: SqliteRow): TeamAuditEntry {
  return {
    id: integer(row, 'id'),
    at: integer(row, 'at'),
    actorUserId: optionalText(row, 'actor_user_id'),
    actorDeviceId: optionalText(row, 'actor_device_id'),
    action: text(row, 'action'),
    targetType: optionalText(row, 'target_type'),
    targetId: optionalText(row, 'target_id'),
    detail: json(optionalText(row, 'detail'))
  }
}
