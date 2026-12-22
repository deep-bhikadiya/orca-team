// Orca Team: role permissions, per-project and per-session grants, team settings and the audit log.
import type SyncDatabase from '../../sqlite/sync-database'
import { isTeamPermission, type TeamPermission } from './team-permissions'
import { TeamStoreError } from './team-store-error'
import { toAuditEntry, toProjectAccess, toSessionAccess, toSetting } from './team-store-rows'
import { inTeamTransaction } from './team-store-transaction'
import type {
  TeamAuditEntry,
  TeamProjectAccess,
  TeamProjectAccessLevel,
  TeamRole,
  TeamSessionAccess,
  TeamSessionAccessLevel,
  TeamSetting
} from './team-store-types'
import { TEAM_PROJECT_ACCESS_LEVELS, TEAM_SESSION_ACCESS_LEVELS } from './team-store-types'
import { requireUser } from './team-store-users'

export type TeamAuditInput = {
  action: string
  actorUserId?: string | null
  actorDeviceId?: string | null
  targetType?: string | null
  targetId?: string | null
  detail?: unknown
}

export function permissionsForRole(db: SyncDatabase, role: TeamRole): TeamPermission[] {
  return db
    .prepare('SELECT permission FROM role_permissions WHERE role = ? ORDER BY permission')
    .all(role)
    .map((row) => row.permission)
    .filter(
      (value): value is TeamPermission => typeof value === 'string' && isTeamPermission(value)
    )
}

/** Replaces a role's grants. The owner always keeps every permission. */
export function setRolePermissions(
  db: SyncDatabase,
  role: Exclude<TeamRole, 'owner'>,
  permissions: readonly string[]
): TeamPermission[] {
  if (role !== 'admin' && role !== 'member') {
    throw new TeamStoreError('owner_protected', "The owner's permissions cannot be changed.")
  }
  const unknown = permissions.filter((permission) => !isTeamPermission(permission))
  if (unknown.length) {
    throw new TeamStoreError('invalid_argument', `Unknown permission ${unknown.join(', ')}.`)
  }
  return inTeamTransaction(db, () => {
    db.prepare('DELETE FROM role_permissions WHERE role = ?').run(role)
    const insert = db.prepare('INSERT INTO role_permissions (role, permission) VALUES (?, ?)')
    for (const permission of new Set(permissions)) {
      insert.run(role, permission)
    }
    return permissionsForRole(db, role)
  })
}

/** False for anyone not active, whatever their role grants. */
export function userHasPermission(
  db: SyncDatabase,
  userId: string,
  permission: TeamPermission
): boolean {
  return (
    db
      .prepare(
        `SELECT 1 FROM users u JOIN role_permissions p ON p.role = u.role
         WHERE u.id = ? AND u.status = 'active' AND p.permission = ?`
      )
      .get(userId, permission) !== undefined
  )
}

export function grantProjectAccess(
  db: SyncDatabase,
  input: {
    userId: string
    projectId: string
    level: TeamProjectAccessLevel
    grantedBy?: string | null
  },
  now: number
): TeamProjectAccess {
  if (!TEAM_PROJECT_ACCESS_LEVELS.includes(input.level) || !input.projectId) {
    throw new TeamStoreError('invalid_argument', 'A project and access level are required.')
  }
  requireUser(db, input.userId)
  db.prepare(
    `INSERT INTO project_access (user_id, project_id, level, granted_by, granted_at) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(user_id, project_id) DO UPDATE SET level = excluded.level,
       granted_by = excluded.granted_by, granted_at = excluded.granted_at`
  ).run(input.userId, input.projectId, input.level, input.grantedBy ?? null, now)
  return toProjectAccess(
    db
      .prepare('SELECT * FROM project_access WHERE user_id = ? AND project_id = ?')
      .get(input.userId, input.projectId) ?? {}
  )
}

export function revokeProjectAccess(db: SyncDatabase, userId: string, projectId: string): void {
  db.prepare('DELETE FROM project_access WHERE user_id = ? AND project_id = ?').run(
    userId,
    projectId
  )
}

export function listProjectAccess(
  db: SyncDatabase,
  filter: { userId?: string; projectId?: string } = {}
): TeamProjectAccess[] {
  return db
    .prepare(
      `SELECT * FROM project_access WHERE (?1 IS NULL OR user_id = ?1) AND (?2 IS NULL OR project_id = ?2)
       ORDER BY user_id, project_id`
    )
    .all(filter.userId ?? null, filter.projectId ?? null)
    .map(toProjectAccess)
}

export function grantSessionAccess(
  db: SyncDatabase,
  input: {
    userId: string
    agentSessionId: string
    level: TeamSessionAccessLevel
    grantedBy?: string | null
  },
  now: number
): TeamSessionAccess {
  if (!TEAM_SESSION_ACCESS_LEVELS.includes(input.level) || !input.agentSessionId) {
    throw new TeamStoreError('invalid_argument', 'A session and access level are required.')
  }
  requireUser(db, input.userId)
  db.prepare(
    `INSERT INTO session_access (user_id, agent_session_id, level, granted_by, granted_at) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(user_id, agent_session_id) DO UPDATE SET level = excluded.level,
       granted_by = excluded.granted_by, granted_at = excluded.granted_at`
  ).run(input.userId, input.agentSessionId, input.level, input.grantedBy ?? null, now)
  return toSessionAccess(
    db
      .prepare('SELECT * FROM session_access WHERE user_id = ? AND agent_session_id = ?')
      .get(input.userId, input.agentSessionId) ?? {}
  )
}

export function revokeSessionAccess(
  db: SyncDatabase,
  userId: string,
  agentSessionId: string
): void {
  db.prepare('DELETE FROM session_access WHERE user_id = ? AND agent_session_id = ?').run(
    userId,
    agentSessionId
  )
}

export function listSessionAccess(
  db: SyncDatabase,
  filter: { userId?: string; agentSessionId?: string } = {}
): TeamSessionAccess[] {
  return db
    .prepare(
      `SELECT * FROM session_access WHERE (?1 IS NULL OR user_id = ?1) AND (?2 IS NULL OR agent_session_id = ?2)
       ORDER BY user_id, agent_session_id`
    )
    .all(filter.userId ?? null, filter.agentSessionId ?? null)
    .map(toSessionAccess)
}

export function getSetting(db: SyncDatabase, key: string): TeamSetting | null {
  const row = db.prepare('SELECT * FROM team_settings WHERE key = ?').get(key)
  return row ? toSetting(row) : null
}

export function listSettings(db: SyncDatabase): TeamSetting[] {
  return db.prepare('SELECT * FROM team_settings ORDER BY key').all().map(toSetting)
}

export function setSetting(
  db: SyncDatabase,
  key: string,
  value: unknown,
  updatedBy: string | null,
  now: number
): TeamSetting {
  const encoded = JSON.stringify(value)
  if (!key || encoded === undefined) {
    throw new TeamStoreError('invalid_argument', 'A setting needs a key and a JSON value.')
  }
  db.prepare(
    `INSERT INTO team_settings (key, value, updated_at, updated_by) VALUES (?, ?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at,
       updated_by = excluded.updated_by`
  ).run(key, encoded, now, updatedBy)
  return toSetting(db.prepare('SELECT * FROM team_settings WHERE key = ?').get(key) ?? {})
}

export function appendAudit(db: SyncDatabase, input: TeamAuditInput, now: number): number {
  if (!input.action) {
    throw new TeamStoreError('invalid_argument', 'An audit entry needs an action.')
  }
  const result = db
    .prepare(
      `INSERT INTO audit_log (at, actor_user_id, actor_device_id, action, target_type, target_id, detail)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      now,
      input.actorUserId ?? null,
      input.actorDeviceId ?? null,
      input.action,
      input.targetType ?? null,
      input.targetId ?? null,
      input.detail === undefined ? null : JSON.stringify(input.detail)
    )
  return Number(result.lastInsertRowid)
}

/** Newest first; pass the last id seen as `beforeId` for the next page. */
export function listAudit(
  db: SyncDatabase,
  options: { limit?: number; beforeId?: number; actorUserId?: string } = {}
): TeamAuditEntry[] {
  const limit = Math.min(Math.max(Math.trunc(options.limit ?? 100), 1), 1000)
  return db
    .prepare(
      `SELECT * FROM audit_log WHERE (?1 IS NULL OR id < ?1) AND (?2 IS NULL OR actor_user_id = ?2)
       ORDER BY id DESC LIMIT ?3`
    )
    .all(options.beforeId ?? null, options.actorUserId ?? null, limit)
    .map(toAuditEntry)
}

/** Retention: drops entries older than `before`; returns how many went. */
export function pruneAudit(db: SyncDatabase, before: number): number {
  return Number(db.prepare('DELETE FROM audit_log WHERE at < ?').run(before).changes)
}

export type TeamTerminalOwner = { handle: string; userId: string; createdAt: number }

export function recordTerminalOwner(
  db: SyncDatabase,
  input: { handle: string; userId: string },
  now: number
): void {
  if (!input.handle || !input.userId) {
    throw new TeamStoreError('invalid_argument', 'A terminal handle and person are required.')
  }
  db.prepare(
    `INSERT INTO terminal_owners (handle, user_id, created_at) VALUES (?, ?, ?)
     ON CONFLICT(handle) DO NOTHING`
  ).run(input.handle, input.userId, now)
}

export function listTerminalOwners(db: SyncDatabase): TeamTerminalOwner[] {
  return db
    .prepare('SELECT handle, user_id, created_at FROM terminal_owners ORDER BY created_at')
    .all()
    .map((row) => ({
      handle: String(row.handle),
      userId: String(row.user_id),
      createdAt: Number(row.created_at)
    }))
}

const FIRST_ACCOUNT = 20_001
const LAST_ACCOUNT = 59_999

export type TeamUserAccount = { userId: string; uid: number }

/** Every person's account number, giving one to anyone who has none yet. */
export function ensureUserAccounts(db: SyncDatabase, now: number): TeamUserAccount[] {
  return inTeamTransaction(db, () => {
    const missing = db
      .prepare(
        `SELECT id FROM users WHERE id NOT IN (SELECT user_id FROM user_accounts)
         ORDER BY created_at, id`
      )
      .all()
    const highest = db.prepare('SELECT MAX(uid) AS uid FROM user_accounts').get()
    let next = Math.max(FIRST_ACCOUNT, Number(highest?.uid ?? 0) + 1)
    for (const row of missing) {
      if (next > LAST_ACCOUNT) {
        throw new TeamStoreError('invalid_argument', 'No account numbers are left.')
      }
      db.prepare('INSERT INTO user_accounts (user_id, uid, created_at) VALUES (?, ?, ?)').run(
        String(row.id),
        next,
        now
      )
      next += 1
    }
    return db
      .prepare('SELECT user_id, uid FROM user_accounts ORDER BY uid')
      .all()
      .map((row) => ({ userId: String(row.user_id), uid: Number(row.uid) }))
  })
}

export type TeamGithubConnection = {
  userId: string
  login: string
  sealedToken: string
  scopes: string | null
  connectedAt: number
}

export function setGithubConnection(
  db: SyncDatabase,
  input: Omit<TeamGithubConnection, 'connectedAt'>,
  now: number
): void {
  db.prepare(
    `INSERT INTO user_github (user_id, login, sealed_token, scopes, connected_at) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET login = excluded.login, sealed_token = excluded.sealed_token,
       scopes = excluded.scopes, connected_at = excluded.connected_at`
  ).run(input.userId, input.login, input.sealedToken, input.scopes, now)
}

export function removeGithubConnection(db: SyncDatabase, userId: string): void {
  db.prepare('DELETE FROM user_github WHERE user_id = ?').run(userId)
}

export function listGithubConnections(db: SyncDatabase): TeamGithubConnection[] {
  return db
    .prepare('SELECT user_id, login, sealed_token, scopes, connected_at FROM user_github')
    .all()
    .map((row) => ({
      userId: String(row.user_id),
      login: String(row.login),
      sealedToken: String(row.sealed_token),
      scopes: row.scopes === null ? null : String(row.scopes),
      connectedAt: Number(row.connected_at)
    }))
}
