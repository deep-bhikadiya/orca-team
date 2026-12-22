import { describe, expect, it } from 'vitest'
import { narrowClientEvent, narrowLayoutFrame } from './team-stream-scope'

const has = (project: string | undefined) => project === 'repo-a' || project === 'folder:f1'

describe('team stream scope', () => {
  it("keeps a member's layout snapshot and records to their projects without dropping the frame", () => {
    const snapshot = {
      type: 'snapshot',
      seq: 4,
      workspaces: [
        { key: 'worktree:repo-a::/w/a', layout: {} },
        { key: 'worktree:repo-b::/w/b', layout: {} },
        { key: 'folder:f1', layout: {} }
      ]
    }
    expect(narrowLayoutFrame(snapshot, has)).toEqual({
      ...snapshot,
      workspaces: [snapshot.workspaces[0], snapshot.workspaces[2]]
    })
    const records = {
      type: 'records',
      epoch: 'e',
      seq: 5,
      workspaces: [{ key: 'worktree:repo-b::/w/b' }]
    }
    expect(narrowLayoutFrame(records, has)).toEqual({ ...records, workspaces: [] })
    expect(narrowLayoutFrame({ type: 'workspace', key: 'worktree:repo-b::/x' }, has)).toBeNull()
  })

  it("withholds client events about another project's repo or worktree", () => {
    expect(narrowClientEvent({ type: 'worktreesChanged', repoId: 'repo-b' }, has)).toBeNull()
    expect(narrowClientEvent({ type: 'x', worktreeId: 'repo-b::/w' }, has)).toBeNull()
    const mine = { type: 'worktreesChanged', repoId: 'repo-a' }
    expect(narrowClientEvent(mine, has)).toBe(mine)
    const general = { type: 'reposChanged' }
    expect(narrowClientEvent(general, has)).toBe(general)
  })
})
