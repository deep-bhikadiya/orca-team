// Orca Team: what the sidebar and tabs say about a session: its state, prompt, latest message and the names
// made from them. A member sees that for their own sessions and shared ones. Someone else's stays listed
// with who started it, so that they can ask for it.
import {
  applyAgentPaneActivityFlags,
  createAgentPaneActivityFlags,
  rankWorktreeStatus,
  type WorktreeStatus
} from '../../../shared/worktree/row-display/worktree-status-rollup'
import type { RuntimeWorktreeAgentRow } from '../../../shared/worktree/catalog/runtime-worktree-contracts'
import type { OrcaRuntimeService } from '../../runtime/orca-runtime'
import { narrowBotEvent, withoutOthersBots } from '../bots/team-bot-events'
import type { PaneRuntime } from './team-pane-person'
import { seesPane, type SessionReach } from './team-session-content'

type Row = Record<string, unknown>
const isRow = (value: unknown): value is Row =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const text = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined)

/** Whether the member may see a session, by its handle or its pane. */
type Sees = { handle: (handle: string) => boolean; pane: (paneKey: string) => boolean }

const reachOf = (runtime: PaneRuntime, member: SessionReach): Sees => {
  return {
    handle: (id) => member.terminal(id) !== null,
    pane: (paneKey) => seesPane(paneKey, runtime, member)
  }
}

const without = (row: Row, fields: readonly string[]): Row =>
  Object.fromEntries(Object.entries(row).filter(([field]) => !fields.includes(field)))

/** What the tab strip needs to place and open a tab; anything new stays out until it is added here. */
const ANOTHERS_TAB: ReadonlySet<string> = new Set([
  'type',
  'id',
  'parentTabId',
  'leafId',
  'ptyId',
  'incarnationId',
  'terminal',
  'status',
  'terminalTheme',
  'parentLayout',
  'customTitle',
  'quickCommandLabel',
  'launchAgent',
  'color',
  'isPinned',
  'isActive',
  'viewMode'
])
const LEAF_TEXT = ['titlesByLeafId', 'buffersByLeafId', 'scrollbackRefsByLeafId'] as const

function sessionTab(row: Row, tabId: string, sees: Sees): Row {
  const seesLeaf = (leafId: string): boolean => sees.pane(`${tabId}:${leafId}`)
  const layout = isRow(row.parentLayout) ? { ...row.parentLayout } : undefined
  for (const field of LEAF_TEXT) {
    const byLeaf = layout?.[field]
    if (layout && isRow(byLeaf)) {
      layout[field] = Object.fromEntries(Object.entries(byLeaf).filter(([leaf]) => seesLeaf(leaf)))
    }
  }
  const tab = layout ? { ...row, parentLayout: layout } : row
  const handle = text(row.terminal)
  if (handle ? sees.handle(handle) : seesLeaf(String(row.leafId))) {
    return tab
  }
  return {
    ...Object.fromEntries(Object.entries(tab).filter(([field]) => ANOTHERS_TAB.has(field))),
    // The live title is the agent's: often its state and what it works on.
    title: text(row.customTitle) ?? text(row.quickCommandLabel) ?? 'Terminal',
    agentStatus: null
  }
}

/** `session.tabs.*`: replies, snapshots and changes, wherever they carry a terminal tab. */
function sessionTabs(value: unknown, sees: Sees): unknown {
  if (Array.isArray(value)) {
    return value.map((entry) => sessionTabs(entry, sees))
  }
  if (!isRow(value)) {
    return value
  }
  const tabId = value.type === 'terminal' ? text(value.parentTabId) : undefined
  return tabId !== undefined
    ? sessionTab(value, tabId, sees)
    : Object.fromEntries(
        Object.entries(value)
          // Names agents by what they work on; clients do without it, as with older servers.
          .filter(([field]) => field !== 'agentSenderAssociations')
          .map(([field, entry]) => [field, sessionTabs(entry, sees)])
      )
}

/** `terminal.list` draws each workspace's tabs, colleagues' included: those keep their place, not their title. */
function visualLayout(value: unknown, sees: Sees): unknown {
  if (Array.isArray(value)) {
    return value.map((entry) => visualLayout(entry, sees))
  }
  if (!isRow(value)) {
    return value
  }
  const titled = 'title' in value && !handlesIn(value).some(sees.handle)
  return Object.fromEntries(
    Object.entries(value).map(([field, entry]) => [
      field,
      titled && field === 'title' ? null : visualLayout(entry, sees)
    ])
  )
}

/** The terminals of a drawn pane, or of a tab's panes. */
function handlesIn(value: unknown): string[] {
  return isRow(value)
    ? [value.handle, value.panes, value.first, value.second].flatMap((entry) =>
        typeof entry === 'string' ? entry : handlesIn(entry)
      )
    : []
}

const PANE_TEXT = ['title', 'liveTitle', 'launchStatus', 'statusReason']
const TAB_TEXT = ['generatedTitle', 'aiVaultTitle']

/** One `layout.subscribe` stream. Its later frames name a tab without its panes, so those are remembered. */
export function layoutNarrower(runtime: PaneRuntime, member: SessionReach) {
  const sees = reachOf(runtime, member)
  const panesOfTab = new Map<string, string[]>()
  const tabOfPane = new Map<string, string>()
  const remember = (tabId: string, panes: unknown): void => {
    const leaves = Array.isArray(panes)
      ? panes.flatMap((pane) => (isRow(pane) ? (text(pane.leafId) ?? []) : []))
      : []
    panesOfTab.set(tabId, leaves)
    leaves.forEach((leaf) => tabOfPane.set(leaf, tabId))
  }
  const pane = (row: unknown): unknown => {
    if (!isRow(row)) {
      return row
    }
    const leaf = String(row.leafId)
    const handle = text(row.terminalHandle)
    return (handle ? sees.handle(handle) : sees.pane(`${tabOfPane.get(leaf)}:${leaf}`))
      ? row
      : without(row, PANE_TEXT)
  }
  const tab = (row: unknown): unknown => {
    const tabId = isRow(row) ? text(row.id) : undefined
    if (!isRow(row) || !tabId || !isRow(row.terminal)) {
      return row
    }
    const { terminal } = row
    const whole = Array.isArray(terminal.panes)
    if (whole) {
      remember(tabId, terminal.panes)
    }
    const shown = (panesOfTab.get(tabId) ?? []).some((leaf) => sees.pane(`${tabId}:${leaf}`))
      ? row
      : without(row, TAB_TEXT)
    return whole
      ? { ...shown, terminal: { ...terminal, panes: rows(terminal.panes, pane) } }
      : shown
  }
  const rows = (value: unknown, narrow: (row: unknown) => unknown): unknown =>
    Array.isArray(value) ? value.map(narrow) : value
  const changed = (value: unknown, narrow: (row: unknown) => unknown): unknown =>
    isRow(value) ? { ...value, ...('set' in value ? { set: rows(value.set, narrow) } : {}) } : value
  const tree = (row: unknown): unknown => {
    if (isRow(row)) {
      remember(String(row.tabId), row.panes)
      return { ...row, panes: rows(row.panes, pane) }
    }
    return row
  }
  const workspace = (entry: unknown): unknown => {
    if (!isRow(entry)) {
      return entry
    }
    if (isRow(entry.layout)) {
      return { ...entry, layout: { ...entry.layout, tabs: rows(entry.layout.tabs, tab) } }
    }
    // First: the tabs and bindings beside them are read by what these say.
    const paneTrees = changed(entry.paneTrees, tree)
    return {
      ...entry,
      ...('paneTrees' in entry ? { paneTrees } : {}),
      ...('tabs' in entry ? { tabs: changed(entry.tabs, tab) } : {}),
      ...('bindings' in entry ? { bindings: changed(entry.bindings, pane) } : {})
    }
  }
  return (frame: unknown): unknown => {
    if (!isRow(frame)) {
      return frame
    }
    return Array.isArray(frame.workspaces)
      ? { ...frame, workspaces: rows(frame.workspaces, workspace) }
      : workspace(frame)
  }
}

/** `worktree.ps`: the workspace's own state is worked out again from the agents that are left. */
function workspaceRow(row: unknown, sees: Sees): unknown {
  if (!isRow(row) || !Array.isArray(row.agents)) {
    return row
  }
  const agents = row.agents.filter(
    (agent): agent is RuntimeWorktreeAgentRow => isRow(agent) && sees.pane(String(agent.paneKey))
  )
  const flags = createAgentPaneActivityFlags()
  agents.forEach((agent) => applyAgentPaneActivityFlags(flags, agent))
  const sidebarStatus = rankWorktreeStatus(row.status === 'inactive' ? 'inactive' : 'active', flags)
  const { workingMode: _mode, ...rest } = row
  return {
    ...rest,
    agents,
    sidebarStatus,
    status: OLDER_STATUS[sidebarStatus] ?? sidebarStatus,
    ...(sidebarStatus === 'monitoring' ? { workingMode: 'monitoring' } : {}),
    // The last line of whichever terminal wrote last.
    preview: ''
  }
}

/** `status` has fewer values than `sidebarStatus`. */
const OLDER_STATUS: Partial<Record<WorktreeStatus, string>> = {
  monitoring: 'working',
  failed: 'done',
  interrupted: 'done',
  unconfirmed: 'done'
}

const keep = (result: unknown, field: string, shown: (row: unknown) => boolean): unknown =>
  isRow(result) && Array.isArray(result[field])
    ? { ...result, [field]: result[field].filter(shown) }
    : result

/** What a call or stream frame says about sessions and the bots behind them, for this member; null withholds a
 *  frame. */
export function narrowSessionStatus(
  method: string,
  answer: unknown,
  runtime: OrcaRuntimeService,
  member: SessionReach
): unknown {
  const sees = reachOf(runtime, member)
  if (method.startsWith('session.tabs.')) {
    return sessionTabs(answer, sees)
  }
  if (!isRow(answer)) {
    return answer
  }
  const result = WORKSPACES.has(method) ? withoutOthersBots(answer, runtime, member.has) : answer
  switch (method) {
    case 'worktree.ps':
      return Array.isArray(result.worktrees)
        ? { ...result, worktrees: result.worktrees.map((row) => workspaceRow(row, sees)) }
        : result
    case 'terminal.list':
      return 'visualLayouts' in result
        ? { ...result, visualLayouts: visualLayout(result.visualLayouts, sees) }
        : result
    case 'agent.list':
      return keep(result, 'agents', (row) => isRow(row) && sees.pane(String(row.paneKey)))
    case 'agentActivity.orchestration':
      // The second holds the work that ended.
      return ['contexts', 'restoredContexts'].reduce(
        (kept, field) =>
          isRow(kept[field])
            ? {
                ...kept,
                [field]: Object.fromEntries(
                  Object.entries(kept[field]).filter(([paneKey]) => sees.pane(paneKey))
                )
              }
            : kept,
        result
      )
    case 'runtime.clientEvents.subscribe':
      return narrowBotEvent(clientEvent(result, sees), runtime, member.has)
  }
  return result
}

function clientEvent(event: Row, sees: Sees): Row | null {
  if (event.type === 'nativeChatLaunchDraftResolved') {
    // Quotes a prompt and names only a tab.
    return null
  }
  if (event.type !== 'terminalSideEffects' || !isRow(event.batch)) {
    return event
  }
  const { paneKey } = event.batch
  return typeof paneKey === 'string' && sees.pane(paneKey) ? event : null
}

const STATUS_METHODS: ReadonlySet<string> = new Set([
  'terminal.list',
  'agent.list',
  'agentActivity.orchestration',
  'runtime.clientEvents.subscribe'
])

/** Answers with workspaces in them, which name the bot that works there. */
const WORKSPACES: ReadonlySet<string> = new Set([
  'worktree.ps',
  'worktree.list',
  'worktree.detectedList',
  'worktree.show',
  'worktree.set',
  'worktree.create',
  'worktree.adoptProvisionedRoot',
  'folderWorkspace.list',
  'folderWorkspace.show',
  'folderWorkspace.create',
  'folderWorkspace.update'
])

export const carriesSessionStatus = (method: string): boolean =>
  method.startsWith('session.tabs.') || WORKSPACES.has(method) || STATUS_METHODS.has(method)
