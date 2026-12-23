// Orca Team: who wrote the last message each chat's agent got, so a restart still knows.
import type SyncDatabase from '../../sqlite/sync-database'

/** No person: the last message was an agent's or Orca's own. That is kept too, or a restart would bring
 *  back whoever wrote before it. */
export type TeamChatWriter = { sessionId: string; userId: string | null }

export function recordChatWriter(db: SyncDatabase, input: TeamChatWriter, now: number): void {
  db.prepare(
    `INSERT INTO chat_writers (session_id, user_id, written_at) VALUES (?, ?, ?)
     ON CONFLICT(session_id) DO UPDATE SET user_id = excluded.user_id, written_at = excluded.written_at`
  ).run(input.sessionId, input.userId, now)
}

export function listChatWriters(db: SyncDatabase): TeamChatWriter[] {
  return db
    .prepare('SELECT session_id, user_id FROM chat_writers')
    .all()
    .map((row) => ({
      sessionId: String(row.session_id),
      userId: row.user_id === null ? null : String(row.user_id)
    }))
}
