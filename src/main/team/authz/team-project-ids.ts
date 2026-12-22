// Orca Team: which project a worktree id belongs to.
import { splitWorktreeId } from '../../../shared/worktree/id'

/** The project a worktree id or `id:` selector belongs to; undefined for anything else. */
export function projectOfWorktree(value: string | undefined): string | undefined {
  if (!value) {
    return undefined
  }
  const id = value.startsWith('id:') ? value.slice(3) : value
  if (id.startsWith('folder:')) {
    return id.split('::')[0]
  }
  return splitWorktreeId(id)?.repoId || undefined
}

/** The project a workspace key (`worktree:<id>` or `folder:<id>`) belongs to. */
export function projectOfWorkspaceKey(key: string | undefined): string | undefined {
  if (!key) {
    return undefined
  }
  if (key.startsWith('worktree:')) {
    return projectOfWorktree(key.slice('worktree:'.length))
  }
  return key.startsWith('folder:') ? key : undefined
}
