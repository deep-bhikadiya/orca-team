// Orca Team: whose each bot is, by the project of its home folder.
import type SyncDatabase from '../../sqlite/sync-database'

export type TeamBotHome = { projectId: string; userId: string | null }

/** The first person of a home stays. One noted without a person gets theirs once it is known. */
export function recordBotHome(
  db: SyncDatabase,
  { projectId, userId }: TeamBotHome,
  now: number
): void {
  db.prepare(
    `INSERT INTO bot_homes (project_id, user_id, created_at) VALUES (?, ?, ?)
     ON CONFLICT(project_id) DO UPDATE SET user_id = COALESCE(user_id, excluded.user_id)`
  ).run(projectId, userId, now)
}

export function listBotHomes(db: SyncDatabase): TeamBotHome[] {
  return db
    .prepare('SELECT project_id, user_id FROM bot_homes')
    .all()
    .map((row) => ({
      projectId: String(row.project_id),
      userId: typeof row.user_id === 'string' ? row.user_id : null
    }))
}
