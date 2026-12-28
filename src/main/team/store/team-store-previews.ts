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
  /** Null for a preview from before links were fixed. */
  app: PreviewedApp | null
}

/** What tells an app from others that may run on its port later. */
export type PreviewedApp = {
  /** Started by the project's chats, else by `createdBy`. */
  ofChats: boolean
  folder: string
  /** Only for one that the server runs. */
  commandHash: string | null
}

/** The project's own part of its links. Never another one later, and never another project's. */
export function ensurePreviewCode(db: SyncDatabase, projectId: string, fresh: string): string {
  db.prepare(
    'INSERT INTO preview_codes (project_id, code, created_at) VALUES (?, ?, ?) ON CONFLICT(project_id) DO NOTHING'
  ).run(projectId, fresh, Date.now())
  const row = db.prepare('SELECT code FROM preview_codes WHERE project_id = ?').get(projectId)
  return String(row?.code)
}

export function savePreview(db: SyncDatabase, preview: StoredPreview): void {
  db.prepare(
    `INSERT OR REPLACE INTO previews
       (id, project_id, port, audience, created_by, created_at, of_chats, folder, command_hash)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    preview.id,
    preview.projectId,
    preview.port,
    preview.audience,
    preview.createdBy,
    preview.createdAt,
    preview.app && Number(preview.app.ofChats),
    preview.app?.folder ?? null,
    preview.app?.commandHash ?? null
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
      createdAt: Number(row.created_at),
      app:
        typeof row.folder === 'string'
          ? {
              ofChats: row.of_chats === 1,
              folder: row.folder,
              commandHash: typeof row.command_hash === 'string' ? row.command_hash : null
            }
          : null
    }))
}
