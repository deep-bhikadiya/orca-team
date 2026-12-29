// Orca Team: apps that poll a list ask only for what changed since the one they hold. For a member that is
// worked out after the list is cut to their projects: cut afterwards, it would carry other projects' rows,
// and "unchanged" would keep a project on screen that was taken away.
import { resolveReplySnapshot } from '../../runtime/rpc/workspace-client-views/content-snapshot-id'
import { resolveWorktreeCatalogSnapshot } from '../../runtime/rpc/workspace-client-views/worktree-catalog-snapshot'

type Row = Record<string, unknown>
const isRow = (value: unknown): value is Row => typeof value === 'object' && value !== null

type Since = { afterSnapshotId: string | null; acceptRowDelta: boolean }

const CHANGES: Readonly<Record<string, (own: Row, since: Since) => unknown>> = {
  'repo.list': (own, since) => resolveReplySnapshot(own, since.afterSnapshotId),
  'worktree.ps': (own, { afterSnapshotId, acceptRowDelta }) =>
    Array.isArray(own.worktrees)
      ? resolveWorktreeCatalogSnapshot(
          { ...own, worktrees: own.worktrees },
          { afterSnapshotId, ...(acceptRowDelta ? { acceptRowDelta } : {}) }
        )
      : own
}

/** `list` answers the member's own list for the params it is given; it is never asked for changes. */
export async function ownListChanges(
  method: string,
  params: unknown,
  list: (params: unknown) => Promise<unknown>
): Promise<unknown> {
  const changes = CHANGES[method]
  if (
    !changes ||
    !isRow(params) ||
    (params.afterSnapshotId === undefined && params.acceptRowDelta !== true)
  ) {
    return list(params)
  }
  const { acceptRowDelta, afterSnapshotId, ...rest } = params
  // Null still says that the caller polls, which some lists answer more coarsely.
  const listed = await list({ ...rest, afterSnapshotId: null })
  if (!isRow(listed)) {
    return listed
  }
  const { snapshotId: _everyones, ...own } = listed
  return changes(own, {
    afterSnapshotId: typeof afterSnapshotId === 'string' ? afterSnapshotId : null,
    acceptRowDelta: acceptRowDelta === true
  })
}
