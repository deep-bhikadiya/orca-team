// Orca Team: what agents and people said, reached by a session id, file or notice instead of a terminal.
// A member reads it only for a session they may see: a chat in their project, or a terminal that is
// theirs or was shared with them.
import type { RuntimeParts } from '../../runtime/parts/runtime-part-list'
import { chatPaneKeySessionId } from '../../../shared/agent-session/view/chat-pane-address'
import {
  botGroupIdOfRoomPaneKey,
  botItemUidOfPaneKey
} from '#shared/bots/chats/bot-notification-pane-keys'
import { TEAM_OTHERS_SESSION } from '../../../shared/team/team-records'
import { projectOfChat } from './team-named-projects'
import { terminalOfPane, type PaneRuntime } from './team-pane-person'
import { projectOfAutomation, projectOfWorktree } from './team-project-ids'
import type { TerminalReach } from './team-terminal-scope'

type Row = Record<string, unknown>
const isRow = (value: unknown): value is Row => typeof value === 'object' && value !== null
const text = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined)

export type SessionReach = Pick<TerminalReach, 'terminal'> & {
  has: (project: string | undefined) => boolean
}
export type SessionRuntime = PaneRuntime & {
  parts: {
    agents: Pick<RuntimeParts['agents'], 'getAgentProviderSessionRows'>
    commands: { automations: Pick<RuntimeParts['commands']['automations'], 'show'> }
  }
}

const AUTOMATION_BY_ID = /^automation\.(show|update|delete|runNow|rerun|cancelRun|runs)$/
const HISTORY_BY_FILE = /^aiVault\.(prepareSession\w*|deleteSession)$/

/** A chat's pane has no terminal: whoever has the project may read the chat. */
export function seesPane(paneKey: string, runtime: PaneRuntime, member: SessionReach): boolean {
  const chat = chatPaneKeySessionId(paneKey)
  return chat !== null
    ? member.has(projectOfChat(chat))
    : member.terminal(terminalOfPane(paneKey, runtime)) !== null
}

/** A session the member may read, with the transcript the server knows for it; null for any other. */
function readable(
  sessionId: string | undefined,
  runtime: SessionRuntime,
  member: SessionReach
): { transcriptPath?: string } | null {
  if (!sessionId) {
    return null
  }
  const row = runtime.parts.agents
    .getAgentProviderSessionRows()
    .find(
      ({ providerSession, paneKey }) =>
        providerSession?.id === sessionId && seesPane(paneKey, runtime, member)
    )
  if (row) {
    return { transcriptPath: row.providerSession?.transcriptPath }
  }
  return member.has(projectOfChat(sessionId)) ? {} : null
}

export type SessionContentAdmission = { params: unknown } | { refusal: string }

/** The params the call may run with, or why it is refused. */
export function admitSessionContent(
  method: string,
  params: unknown,
  runtime: SessionRuntime,
  member: SessionReach
): SessionContentAdmission {
  const refused = { refusal: TEAM_OTHERS_SESSION }
  if (!isRow(params)) {
    return { params }
  }
  if (method === 'nativeChat.readSession' || method === 'nativeChat.subscribe') {
    const known = readable(text(params.sessionId), runtime, member)
    const { transcriptPath: _claimed, ...rest } = params
    // The file is the one the server knows: a claimed path could name any file on it.
    return known ? { params: { ...rest, ...known } } : refused
  }
  if (method === 'aiVault.listSessions') {
    // It stands for everyone's sessions, so a change of this member's projects would go unnoticed.
    const { afterFingerprint: _everyones, ...rest } = params
    return { params: rest }
  }
  if (method === 'aiVault.resolveSessionTitles' && Array.isArray(params.requests)) {
    const requests = params.requests.flatMap((request) => {
      const known = isRow(request) ? readable(text(request.sessionId), runtime, member) : null
      return known ? [{ ...request, transcriptPath: known.transcriptPath }] : []
    })
    return { params: { ...params, requests } }
  }
  if (HISTORY_BY_FILE.test(method) && !isRow(params.sourceChat)) {
    const known = readable(text(params.sessionId), runtime, member)
    return known?.transcriptPath && known.transcriptPath === params.filePath ? { params } : refused
  }
  if (method === 'terminal.adoptOrphans' && Array.isArray(params.claims)) {
    const theirs = params.claims.every((claim) => {
      const access = isRow(claim) ? member.terminal(text(claim.terminal)) : null
      return access === 'owner' || access === 'control'
    })
    return theirs ? { params } : refused
  }
  if (AUTOMATION_BY_ID.test(method)) {
    const id = text(params.automationId) ?? text(params.id)
    return !id || member.has(projectOfAutomation(runtime.parts.commands.automations.show(id)))
      ? { params }
      : { refusal: 'That automation belongs to a project you do not have.' }
  }
  return { params }
}

/** A run says which project it was for; an older one is its automation's, or its workspace's once that is gone. */
function projectOfRun(run: Row, runtime: SessionRuntime): string | undefined {
  const context = isRow(run.runContext) ? text(run.runContext.repoId) : undefined
  if (context) {
    return context
  }
  try {
    return projectOfAutomation(runtime.parts.commands.automations.show(String(run.automationId)))
  } catch {
    return projectOfWorktree(text(run.workspaceId))
  }
}

/** Drops rows about other projects' workspaces from a storage or cleanup result, however deep. */
export function withoutOtherProjects(value: unknown, member: Pick<SessionReach, 'has'>): unknown {
  if (Array.isArray(value)) {
    return value
      .filter((row) => {
        const named = isRow(row)
          ? (projectOfWorktree(text(row.worktreeId)) ?? text(row.repoId))
          : undefined
        return named === undefined || member.has(named)
      })
      .map((row) => withoutOtherProjects(row, member))
  }
  return isRow(value)
    ? Object.fromEntries(
        Object.entries(value).map(([key, entry]) => [key, withoutOtherProjects(entry, member)])
      )
    : value
}

/** What the latest notices were about, by id: taking one back names only the id, which spells out a folder. */
const noticePlaces = new Map<string, Row>()
const NOTICES_KEPT = 4096

function noteNotice(id: string, event: Row): void {
  noticePlaces.delete(id)
  noticePlaces.set(id, { worktreeId: event.worktreeId, paneKey: event.paneKey })
  if (noticePlaces.size > NOTICES_KEPT) {
    noticePlaces.delete(noticePlaces.keys().next().value ?? '')
  }
}

/** A bot's item or group room is no session: who has the bot's home sees all of it. */
const isBotsPlace = (paneKey: string): boolean =>
  botItemUidOfPaneKey(paneKey) !== null || botGroupIdOfRoomPaneKey(paneKey) !== null

/** A notice quotes the session it is about; one that names no workspace is news for the server's owner. */
export function maySeeNotice(event: unknown, runtime: PaneRuntime, member: SessionReach): boolean {
  if (!isRow(event) || (event.type !== 'notification' && event.type !== 'dismiss')) {
    return true
  }
  const id = text(event.notificationId) ?? ''
  if (event.type === 'notification' && id) {
    noteNotice(id, event)
  }
  const place = event.type === 'dismiss' ? noticePlaces.get(id) : event
  const paneKey = text(place?.paneKey)
  return (
    member.has(projectOfWorktree(text(place?.worktreeId))) &&
    (paneKey === undefined || isBotsPlace(paneKey) || seesPane(paneKey, runtime, member))
  )
}

const keep = (result: unknown, field: string, shown: (row: unknown) => boolean): unknown =>
  isRow(result) && Array.isArray(result[field])
    ? { ...result, [field]: result[field].filter(shown) }
    : result

type Narrow = (result: unknown, runtime: SessionRuntime, member: SessionReach) => unknown

const readableRows =
  (field: string): Narrow =>
  (result, runtime, member) =>
    keep(result, field, (row) => {
      if (!isRow(row)) {
        return false
      }
      const chat = isRow(row.structuredSession) ? row.structuredSession.sessionId : undefined
      return readable(text(chat) ?? text(row.sessionId), runtime, member) !== null
    })

const WORKSPACE_REPORT: Narrow = (result, _runtime, member) => {
  const report = withoutOtherProjects(result, member)
  const progress = isRow(report) && isRow(report.progress) ? report.progress : undefined
  // What is being measured right now, without saying whose it is.
  return isRow(report) && progress && 'currentRepoDisplayName' in progress
    ? {
        ...report,
        progress: { ...progress, currentRepoDisplayName: null, currentWorktreeDisplayName: null }
      }
    : report
}

/** Answers and stream frames that carry other people's sessions or projects; null withholds a frame. */
const NARROWED: Readonly<Record<string, Narrow>> = {
  'aiVault.listSessions': readableRows('sessions'),
  'aiVault.searchSessions': readableRows('hits'),
  'automation.list': (result, _runtime, member) => {
    const own = keep(result, 'automations', (row) =>
      // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the method's own rows; the helper reads optional fields.
      member.has(projectOfAutomation(row as Parameters<typeof projectOfAutomation>[0]))
    )
    const listed = isRow(own) && Array.isArray(own.automations) ? own.automations : []
    const ids = new Set(listed.map((row) => (isRow(row) ? row.id : undefined)))
    // What each one used, and those whose wait is over.
    const items = keep(own, 'items', (item) => isRow(item) && ids.has(item.automationId))
    return keep(items, 'firedWaits', (id) => ids.has(id))
  },
  // Without an automation it lists the runs of every one, with what their agents wrote.
  'automation.runs': (result, runtime, member) =>
    keep(result, 'runs', (run) => isRow(run) && member.has(projectOfRun(run, runtime))),
  'notifications.getMissedSince': (result, runtime, member) =>
    keep(result, 'notifications', (event) => maySeeNotice(event, runtime, member)),
  'notifications.subscribe': (event, runtime, member) =>
    maySeeNotice(event, runtime, member) ? event : null,
  'agentSession.subscribeTurnCompletions': (event, _runtime, member) => {
    const edge = isRow(event) ? (event.completion ?? event.prompt) : undefined
    return isRow(edge) && !member.has(projectOfChat(text(edge.sessionId) ?? '')) ? null : event
  },
  'terminal.subscribeClaudeAgentViews': (views, runtime, member) =>
    Array.isArray(views)
      ? views.filter((row) => isRow(row) && seesPane(String(row.paneKey), runtime, member))
      : views,
  'workspaceSpace.analyze': WORKSPACE_REPORT,
  'workspaceSpace.analyzeStream': WORKSPACE_REPORT,
  'workspaceSpace.getCachedAnalysis': WORKSPACE_REPORT,
  'workspaceSpace.getAnalysisPage': WORKSPACE_REPORT,
  'workspaceCleanup.scan': WORKSPACE_REPORT,
  'workspaceCleanup.scanStream': WORKSPACE_REPORT,
  'workspaceCleanup.getCachedScan': WORKSPACE_REPORT,
  'workspaceCleanup.preview': WORKSPACE_REPORT
}

export function narrowSessionContent(
  method: string,
  result: unknown,
  runtime: SessionRuntime,
  member: SessionReach
): unknown {
  const narrow = NARROWED[method]
  return narrow ? narrow(result, runtime, member) : result
}

const ADMITTED: ReadonlySet<string> = new Set([
  'nativeChat.readSession',
  'nativeChat.subscribe',
  'aiVault.resolveSessionTitles',
  'terminal.adoptOrphans'
])

export function carriesSessionContent(method: string): boolean {
  return (
    ADMITTED.has(method) ||
    method in NARROWED ||
    HISTORY_BY_FILE.test(method) ||
    AUTOMATION_BY_ID.test(method)
  )
}
