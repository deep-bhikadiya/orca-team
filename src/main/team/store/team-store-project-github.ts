// Orca Team: the GitHub repositories people linked to each project. Its chats and Orca's own Git there use
// people's GitHub accounts for these and for no others.
import type SyncDatabase from '../../sqlite/sync-database'

export type LinkedRepository = {
  projectId: string
  /** GitHub's own number for it, which stays when the repository gets another name. */
  repoId: number
  /** `owner/name` as GitHub had it when linked. */
  fullName: string
  /** The name the project uses, which can be an older one that GitHub still leads to the repository. */
  linkedAs: string
  /** Someone who linked it could push, so pushing is allowed. */
  canPush: boolean
  /** How the project's remote starts, where it isn't one of the usual ways to write a GitHub address. */
  addressStart: string | null
  addedBy: string
  addedAt: number
}

export function linkProjectRepository(
  db: SyncDatabase,
  link: Omit<LinkedRepository, 'addedAt'>,
  now: number
): void {
  db.prepare(
    `INSERT INTO project_github
       (project_id, repo_id, full_name, linked_as, can_push, address_start, added_by, added_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(project_id, repo_id) DO UPDATE SET full_name = excluded.full_name,
       linked_as = excluded.linked_as, can_push = excluded.can_push,
       address_start = excluded.address_start, added_by = excluded.added_by,
       added_at = excluded.added_at`
  ).run(
    link.projectId,
    link.repoId,
    link.fullName,
    link.linkedAs,
    link.canPush ? 1 : 0,
    link.addressStart,
    link.addedBy,
    now
  )
}

export function unlinkProjectRepository(db: SyncDatabase, projectId: string, repoId: number): void {
  db.prepare('DELETE FROM project_github WHERE project_id = ? AND repo_id = ?').run(
    projectId,
    repoId
  )
}

export function listProjectRepositories(db: SyncDatabase): LinkedRepository[] {
  return db
    .prepare('SELECT * FROM project_github ORDER BY added_at, repo_id')
    .all()
    .map((row) => ({
      projectId: String(row.project_id),
      repoId: Number(row.repo_id),
      fullName: String(row.full_name),
      linkedAs: String(row.linked_as),
      canPush: row.can_push === 1,
      addressStart: row.address_start === null ? null : String(row.address_start),
      addedBy: String(row.added_by),
      addedAt: Number(row.added_at)
    }))
}
