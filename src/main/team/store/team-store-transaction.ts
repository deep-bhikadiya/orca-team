import type SyncDatabase from '../../sqlite/sync-database'

/** Runs `operation` in one IMMEDIATE transaction; nested calls join the open one. */
export function inTeamTransaction<T>(db: SyncDatabase, operation: () => T): T {
  if (db.isTransaction) {
    return operation()
  }
  db.exec('BEGIN IMMEDIATE')
  try {
    const result = operation()
    db.exec('COMMIT')
    return result
  } catch (error) {
    // SQLite may already have rolled back (SQLITE_FULL, IOERR); keep the operation's own error.
    if (db.isTransaction) {
      db.exec('ROLLBACK')
    }
    throw error
  }
}
