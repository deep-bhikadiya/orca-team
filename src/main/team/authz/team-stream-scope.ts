// Orca Team: the live streams a restricted member's app builds its sidebar from, kept to their
// projects. Frames are narrowed before they leave, never dropped, so stream positions stay intact.
import type { RuntimeClientEvent } from '../../../shared/remote-runtime/session-graph/runtime-client-events'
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

type EventOf<T extends RuntimeClientEvent['type']> = Extract<RuntimeClientEvent, { type: T }>
/** What a member hears of an event: always, never, only about sessions they may see or bots of theirs (both settled
 *  in team-session-status.ts), or only about their projects. `undefined` is an event that names none. */
type EventScope<T extends RuntimeClientEvent['type']> =
  | 'everyone'
  | 'withheld'
  | 'their sessions'
  | 'their bots'
  | ((event: EventOf<T>) => string | undefined)
const ofWorktree = (event: { worktreeId: string }): string | undefined =>
  projectOfWorktree(event.worktreeId)
const ofRepo = (event: { repoId: string }): string => event.repoId

/** One decision for every live event. The type asks for all of them, so that a new one can't come without. */
export const TEAM_CLIENT_EVENTS: { [T in RuntimeClientEvent['type']]: EventScope<T> } = {
  // Only say that something changed: what the app then reads again is kept to the member's projects.
  reposChanged: 'everyone',
  worktreeRowsChanged: 'everyone',
  automationsChanged: 'everyone',
  agentOrchestrationChanged: 'everyone',
  peerMailReturned: 'everyone',
  activityMarksChanged: 'everyone',
  agentListChanged: 'their bots',
  botsChanged: 'their bots',
  // Settings and tools that all who use the server share.
  settingsChanged: 'everyone',
  workspaceViewChanged: 'everyone',
  botQueueFollowUpsChanged: 'everyone',
  nativeChatQueueFollowUpsChanged: 'everyone',
  nativeChatCiResultLinesChanged: 'everyone',
  agentCliUpdateFinished: 'everyone',
  browserProfilesChanged: 'everyone',
  mcpServersChanged: 'everyone',
  sshStateChanged: 'everyone',
  gitStatusChanged: ofRepo,
  worktreesChanged: ofRepo,
  activateWorktree: ofRepo,
  workspaceMetadataSet: ofRepo,
  pullRequestChanged: ofRepo,
  terminalAgentAttention: ofWorktree,
  worktreeTerminalSleepState: ofWorktree,
  linearLinkedIssueUpdated: ofWorktree,
  orchestrationSessionWorkersChanged: (event) => projectOfChat(event.sessionId),
  notificationAttentionAcknowledged: ({ acknowledgement }) => {
    const workspace = acknowledgement.worktree?.workspaceId
    return projectOfWorkspaceKey(workspace) ?? projectOfWorktree(workspace)
  },
  terminalSideEffects: 'their sessions',
  // Quotes a prompt and names only a tab.
  nativeChatLaunchDraftResolved: 'withheld',
  // The clean-up of the whole server, its owner's own sidebar, and the owner's phone.
  workspaceCleanupRunFinished: 'withheld',
  codexHistorySizeChanged: 'withheld',
  sidebarInputsChanged: 'withheld',
  relayHostsChanged: 'withheld',
  relayHostRowsChanged: 'withheld'
}

/** runtime.clientEvents.subscribe: an event about another project's repo or worktree is withheld. */
export function narrowClientEvent(event: unknown, has: Has): unknown {
  if (!isRow(event)) {
    return event
  }
  // Also for a message to this one app, which is none of the events below.
  const worktreeId = text(event.worktreeId)
  if (worktreeId && !has(projectOfWorktree(worktreeId))) {
    return null
  }
  const repoId = text(event.repoId)
  if (repoId && !has(repoId)) {
    return null
  }
  const scopes: Readonly<Record<string, EventScope<never> | undefined>> = TEAM_CLIENT_EVENTS
  const scope = scopes[text(event.type) ?? '']
  if (typeof scope !== 'function') {
    return scope === 'withheld' ? null : event
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the table's entry for this event's own type.
  const project = scope(event as never)
  return project && !has(project) ? null : event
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
