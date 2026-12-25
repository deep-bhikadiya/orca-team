// Orca Team: who started each terminal and chat, and who each automation belongs to.
import type SyncDatabase from '../../sqlite/sync-database'
import { TeamStoreError } from './team-store-error'
import { inTeamTransaction } from './team-store-transaction'

export type TeamTerminalOwner = {
  handle: string
  userId: string
  /** The pane it ran in; null for a chat, an automation, or one recorded by an older server. */
  leafId: string | null
  /** The project it was started in; null outside any, and when an older server recorded it. */
  projectId: string | null
  /** Its pane was another person's before. */
  wasAnothers: boolean
  createdAt: number
}

export type TeamTerminalStart = {
  handle: string
  userId: string
  leafId?: string
  projectId?: string
  replace?: boolean
  /** Its pane was another person's, whose start may never have been written here. */
  wasAnothers?: boolean
}

/** Keeps the first person of a terminal unless `replace`. One that starts again in its pane stays shared as it
 *  was, but not when it becomes another person's. */
export function recordTerminalOwner(db: SyncDatabase, input: TeamTerminalStart, now: number): void {
  const { handle, userId, leafId = null, projectId = null, replace } = input
  if (!handle || !userId) {
    throw new TeamStoreError('invalid_argument', 'A terminal handle and person are required.')
  }
  inTeamTransaction(db, () => {
    const before = leafId
      ? (db
          .prepare(
            `SELECT handle, user_id, was_anothers FROM terminal_owners WHERE leaf_id = ?
             ORDER BY created_at DESC, rowid DESC LIMIT 1`
          )
          .get(leafId) ??
        db
          .prepare('SELECT handle, user_id, was_anothers FROM terminal_owners WHERE handle = ?')
          .get(handle))
      : undefined
    const isSamePerson = before?.user_id === userId
    const wasAnothers =
      input.wasAnothers || (before && (before.was_anothers || !isSamePerson)) ? 1 : 0
    db.prepare(
      `INSERT INTO terminal_owners (handle, user_id, created_at, leaf_id, project_id, was_anothers)
       VALUES (?1, ?2, ?3, ?4, ?6, ?7)
       ON CONFLICT(handle) DO UPDATE SET
         user_id = CASE WHEN ?5 THEN excluded.user_id ELSE user_id END,
         created_at = CASE WHEN ?4 IS NULL THEN created_at ELSE excluded.created_at END,
         leaf_id = COALESCE(?4, leaf_id),
         project_id = COALESCE(?6, project_id),
         was_anothers = CASE WHEN ?4 IS NULL THEN was_anothers ELSE ?7 END`
    ).run(handle, userId, now, leafId, replace ? 1 : 0, projectId, wasAnothers)
    if (!before || (isSamePerson && before.handle === handle)) {
      return
    }
    db.prepare('DELETE FROM session_access WHERE agent_session_id = ?').run(handle)
    if (isSamePerson) {
      db.prepare(
        `INSERT INTO session_access (user_id, agent_session_id, level, granted_by, granted_at)
         SELECT user_id, ?, level, granted_by, granted_at FROM session_access WHERE agent_session_id = ?`
      ).run(handle, String(before.handle))
    }
  })
}

/** Oldest first, so the last one of a pane is the one it has now. */
export function listTerminalOwners(db: SyncDatabase): TeamTerminalOwner[] {
  return db
    .prepare(
      `SELECT handle, user_id, leaf_id, project_id, was_anothers, created_at FROM terminal_owners
       ORDER BY created_at, rowid`
    )
    .all()
    .map((row) => ({
      handle: String(row.handle),
      userId: String(row.user_id),
      leafId: typeof row.leaf_id === 'string' ? row.leaf_id : null,
      projectId: typeof row.project_id === 'string' ? row.project_id : null,
      wasAnothers: row.was_anothers === 1,
      createdAt: Number(row.created_at)
    }))
}
