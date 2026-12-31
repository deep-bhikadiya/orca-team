// Orca Team: the account numbers in the server container, one for each person and one for each project.
// A number is never given to anyone else, because files on disk keep it.
import type SyncDatabase from '../../sqlite/sync-database'
import { TeamStoreError } from './team-store-error'
import { inTeamTransaction } from './team-store-transaction'

const FIRST_ACCOUNT = 20_001
const LAST_ACCOUNT = 29_999
const FIRST_PROJECT_ACCOUNT = 30_001
// One less than there are: see QUESTIONS_ACCOUNT.
const LAST_PROJECT_ACCOUNT = 59_998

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

/** The project's account number, giving it one if it has none yet. */
export function ensureProjectAccount(db: SyncDatabase, projectId: string, now: number): number {
  return inTeamTransaction(db, () => {
    const known = db.prepare('SELECT uid FROM project_accounts WHERE project_id = ?').get(projectId)
    if (known) {
      return Number(known.uid)
    }
    const highest = db.prepare('SELECT MAX(uid) AS uid FROM project_accounts').get()
    const uid = Math.max(FIRST_PROJECT_ACCOUNT, Number(highest?.uid ?? 0) + 1)
    if (uid > LAST_PROJECT_ACCOUNT) {
      throw new TeamStoreError('invalid_argument', 'No account numbers are left.')
    }
    db.prepare('INSERT INTO project_accounts (project_id, uid, created_at) VALUES (?, ?, ?)').run(
      projectId,
      uid,
      now
    )
    return uid
  })
}

export function listProjectAccounts(db: SyncDatabase): { projectId: string; uid: number }[] {
  return db
    .prepare('SELECT project_id, uid FROM project_accounts ORDER BY uid')
    .all()
    .map((row) => ({ projectId: String(row.project_id), uid: Number(row.uid) }))
}
