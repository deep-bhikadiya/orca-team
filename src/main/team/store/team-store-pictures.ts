// Orca Team: people's profile pictures.
import type SyncDatabase from '../../sqlite/sync-database'

/** `version` changes with every new picture, so a client knows whether it still has the right one. */
export type TeamPictureImage = { version: string; jpeg: string }

export type StoredTeamPicture = TeamPictureImage & { userId: string }

export function setUserPicture(
  db: SyncDatabase,
  userId: string,
  { version, jpeg }: TeamPictureImage,
  now: number
): void {
  db.prepare(
    `INSERT INTO user_pictures (user_id, version, jpeg, updated_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET
       version = excluded.version, jpeg = excluded.jpeg, updated_at = excluded.updated_at`
  ).run(userId, version, jpeg, now)
}

export function removeUserPicture(db: SyncDatabase, userId: string): void {
  db.prepare('DELETE FROM user_pictures WHERE user_id = ?').run(userId)
}

export function listUserPictures(
  db: SyncDatabase,
  userIds: readonly string[]
): StoredTeamPicture[] {
  const one = db.prepare('SELECT user_id, version, jpeg FROM user_pictures WHERE user_id = ?')
  return userIds.flatMap((userId) => {
    const row = one.get(userId)
    return row ? [{ userId, version: String(row.version), jpeg: String(row.jpeg) }] : []
  })
}
