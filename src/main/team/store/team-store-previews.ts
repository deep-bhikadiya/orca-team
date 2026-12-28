// Orca Team: the previews of running apps that people started.
import type SyncDatabase from '../../sqlite/sync-database'
import type { TeamPreviewAudience } from '../../../shared/team/team-previews'

export type StoredPreview = {
  /** The name in its address. */
  id: string
  projectId: string
  port: number
  audience: TeamPreviewAudience
  createdBy: string
  createdAt: number
}

export function savePreview(db: SyncDatabase, preview: StoredPreview): void {
  db.prepare(
    `INSERT INTO previews (id, project_id, port, audience, created_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET audience = excluded.audience`
  ).run(
    preview.id,
    preview.projectId,
    preview.port,
    preview.audience,
    preview.createdBy,
    preview.createdAt
  )
}

export function removePreview(db: SyncDatabase, id: string): void {
  db.prepare('DELETE FROM previews WHERE id = ?').run(id)
}

export function listPreviews(db: SyncDatabase): StoredPreview[] {
  return db
    .prepare('SELECT * FROM previews ORDER BY created_at, id')
    .all()
    .map((row) => ({
      id: String(row.id),
      projectId: String(row.project_id),
      port: Number(row.port),
      // Anything a newer server may have added is the narrower one here.
      audience: row.audience === 'everyone' ? 'everyone' : 'project',
      createdBy: String(row.created_by),
      createdAt: Number(row.created_at)
    }))
}
