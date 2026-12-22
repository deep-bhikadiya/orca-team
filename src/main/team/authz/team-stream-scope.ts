// Orca Team: the live streams a restricted member's app builds its sidebar from, kept to their
// projects. Frames are narrowed before they leave, never dropped, so stream positions stay intact.
import type { RpcStreamingMethod } from '../../runtime/rpc/core'
import { projectOfWorkspaceKey, projectOfWorktree } from './team-project-ids'
import { projectOfChat } from './team-named-projects'

type Row = Record<string, unknown>
const isRow = (value: unknown): value is Row => typeof value === 'object' && value !== null
const text = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined)

type Has = (project: string | undefined) => boolean

function keepKeyed(rows: unknown, has: Has): unknown {
  return Array.isArray(rows)
    ? rows.filter((row) => isRow(row) && has(projectOfWorkspaceKey(text(row.key))))
    : rows
}

/** layout.subscribe: snapshot and records frames keep only the member's workspaces. Per-workspace
 *  events come only from older hosts (this server sends records), so another project's is withheld. */
export function narrowLayoutFrame(frame: unknown, has: Has): unknown {
  if (!isRow(frame)) {
    return frame
  }
  if (frame.type === 'snapshot' || frame.type === 'records') {
    return { ...frame, workspaces: keepKeyed(frame.workspaces, has) }
  }
  if (
    (frame.type === 'workspace' || frame.type === 'removed') &&
    !has(projectOfWorkspaceKey(text(frame.key)))
  ) {
    return null
  }
  return frame
}

/** runtime.clientEvents.subscribe: an event about another project's repo or worktree is withheld. */
export function narrowClientEvent(event: unknown, has: Has): unknown {
  if (!isRow(event)) {
    return event
  }
  const worktreeId = text(event.worktreeId)
  if (worktreeId && !has(projectOfWorktree(worktreeId))) {
    return null
  }
  const repoId = text(event.repoId)
  return repoId && !has(repoId) ? null : event
}

/** session.tabs.subscribeAll: another project's tabs are left out. Its deltas are per workspace, so
 *  leaving a whole workspace out breaks none of the rest. */
export function narrowTabsFrame(frame: unknown, has: Has): unknown {
  if (!isRow(frame)) {
    return frame
  }
  if (Array.isArray(frame.snapshots)) {
    return {
      ...frame,
      snapshots: frame.snapshots.filter(
        (row) => isRow(row) && has(projectOfWorktree(text(row.worktree)))
      )
    }
  }
  const worktree = text(frame.worktree)
  return worktree && !has(projectOfWorktree(worktree)) ? null : frame
}

/** agentSession.subscribeStatus: another project's chats, with their latest prompts, are left out. */
export function narrowChatStatus(event: unknown, has: Has): unknown {
  if (!isRow(event)) {
    return event
  }
  const shown = (id: unknown): boolean => typeof id === 'string' && has(projectOfChat(id))
  const rows = (value: unknown): unknown =>
    Array.isArray(value) ? value.filter((row) => isRow(row) && shown(row.sessionId)) : value
  if (event.type === 'snapshot') {
    return {
      ...event,
      sessions: rows(event.sessions),
      ...('conversationNames' in event ? { conversationNames: rows(event.conversationNames) } : {}),
      ...(Array.isArray(event.namingActiveSessionIds)
        ? { namingActiveSessionIds: event.namingActiveSessionIds.filter(shown) }
        : {})
    }
  }
  return isRow(event.session) && !shown(event.session.sessionId) ? null : event
}

const STREAMS: Readonly<Record<string, (frame: unknown, has: Has) => unknown>> = {
  'layout.subscribe': narrowLayoutFrame,
  'runtime.clientEvents.subscribe': narrowClientEvent,
  'session.tabs.subscribeAll': narrowTabsFrame,
  'agentSession.subscribeStatus': narrowChatStatus
}

/** The stream as a restricted member runs it; any other stream runs as it is. */
export function withTeamStreamScope(method: RpcStreamingMethod, has: Has): RpcStreamingMethod {
  const narrow = STREAMS[method.name]
  if (!narrow) {
    return method
  }
  return {
    ...method,
    handler: (params, context, emit) =>
      method.handler(params, context, (frame) => {
        const kept = narrow(frame, has)
        if (kept !== null) {
          emit(kept)
        }
      })
  }
}
