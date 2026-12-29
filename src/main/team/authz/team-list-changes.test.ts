import { describe, expect, it } from 'vitest'
import * as z from 'zod'
import {
  resolveWorktreeCatalogSnapshot,
  type WorktreeCatalogSnapshotParams
} from '../../runtime/rpc/workspace-client-views/worktree-catalog-snapshot'
import { ownListChanges } from './team-list-changes'

const Polled = z.looseObject({
  snapshotId: z.string(),
  rowsFromBase: z.array(z.unknown()).optional()
})

describe('the changes in a list a member polls', () => {
  const row = (project: string, comment = '') => ({ worktreeId: `${project}::/w`, comment })

  it('are only ever those of their own projects', async () => {
    let everyones = [row('theirs'), row('mine')]
    let projects = ['mine::/w', 'new::/w']
    const poll = async (afterSnapshotId: string | null) =>
      Polled.parse(
        await ownListChanges(
          'worktree.ps',
          { afterSnapshotId, acceptRowDelta: true },
          async (params) => {
            // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the params given above, less one.
            const asked = params as WorktreeCatalogSnapshotParams
            const listed = resolveWorktreeCatalogSnapshot({ worktrees: everyones }, asked)
            // Like the lists' own filter, this knows only whole lists.
            return 'worktrees' in listed
              ? {
                  ...listed,
                  worktrees: listed.worktrees.filter((kept) => projects.includes(kept.worktreeId))
                }
              : listed
          }
        )
      )
    const first = await poll(null)
    expect(first.worktrees).toEqual([row('mine')])

    everyones = [row('theirs', 'private'), row('mine')]
    expect(await poll(first.snapshotId)).toEqual({ unchanged: true, snapshotId: first.snapshotId })

    everyones = [row('theirs', 'private'), row('mine'), row('new')]
    const next = await poll(first.snapshotId)
    expect(next.rowsFromBase).toEqual([0, row('new')])

    // The server's list stays the same, but a project is no longer theirs.
    projects = ['new::/w']
    expect((await poll(next.snapshotId)).rowsFromBase).toEqual([1])
  })
})
