// Orca Team: an app picks the id of each pane it makes, and that id says whose the pane is. So a member can't
// make or move a pane under the id of a colleague's, open or closed: what they chose for it to run would start
// as that colleague.
import type { RuntimeParts } from '../../runtime/parts/runtime-part-list'
import { activeTeamDirectory } from './team-directory'
import type { TerminalReach } from './team-terminal-scope'

type Row = Record<string, unknown>
const isRow = (value: unknown): value is Row => typeof value === 'object' && value !== null
type Reach = Pick<TerminalReach, 'isAnothers'>

/** The calls that make a pane. */
const MAKES_PANE: ReadonlySet<string> = new Set([
  'agent.launch',
  'agent.launchReplay',
  'terminal.adoptOrphans',
  'terminal.create',
  'terminal.createAgentSession',
  'terminal.ensureAgentSession',
  'terminal.split'
])
/** The commands of `layout.apply` that make one, or choose where it starts. */
const PLACES_PANE: ReadonlySet<string> = new Set([
  'applyDefaultTabs',
  'createTerminalTab',
  'movePaneToNewTab',
  'movePaneToTab',
  'splitPane'
])
/** `callerPaneKey` is the pane a new tab opens next to, which nothing starts in. */
const PANE_FIELD = /leafId$|(?<!^caller)paneKey$/i

type PlacedPanes = {
  leafIds: string[]
  /** The tab whose panes these are from now on: all of them, and no others. */
  allOfTab?: string
}

/** Every pane in the params, at any depth, by its own id: a pane key also names its tab. */
function panesIn(value: unknown): string[] {
  return isRow(value)
    ? Object.entries(value).flatMap(([key, inner]) =>
        typeof inner === 'string' && PANE_FIELD.test(key)
          ? [inner.split(':').at(-1)!]
          : panesIn(inner)
      )
    : []
}

/** The panes a call would make, split or move; null when it names none for that. */
export function panesPlacedBy(method: string, params: unknown): PlacedPanes | null {
  const { command, root, tabId } = isRow(params) ? params : {}
  if (method === 'session.tabs.updatePaneLayout') {
    return isRow(root) ? { leafIds: panesIn(root), allOfTab: String(tabId) } : null
  }
  const isPlacing =
    MAKES_PANE.has(method) ||
    (method === 'layout.apply' && isRow(command) && PLACES_PANE.has(String(command.type)))
  const leafIds = isPlacing ? panesIn(params) : []
  return leafIds.length > 0 ? { leafIds } : null
}

/** Whether a colleague's terminal runs in a pane or did last, and this person may not type into it. */
export function isAnothersPane(leafId: string, reach: Reach): boolean {
  const terminal = activeTeamDirectory()?.terminalInPane(leafId)
  return terminal !== undefined && reach.isAnothers(terminal)
}

type LayoutRuntime = {
  parts: { layout: Pick<RuntimeParts['layout'], 'subscribeWorkspaceLayouts'> }
}

/** Every terminal tab, those whose terminals have not started again included. */
export function savedTabs(
  runtime: LayoutRuntime
): { ids: string[]; worktreeId: string; leafIds: string[] }[] {
  const { snapshot, unsubscribe } = runtime.parts.layout.subscribeWorkspaceLayouts(() => {})
  unsubscribe()
  return snapshot.flatMap(({ layout: { worktreeId, tabs } }) =>
    tabs.flatMap(({ id, entityId, terminal }) =>
      // A tab goes by its place in the tab bar or by its terminals' tab, which can differ.
      terminal
        ? { ids: [id, entityId], worktreeId, leafIds: terminal.panes.map(({ leafId }) => leafId) }
        : []
    )
  )
}

/** Whether a call would place a colleague's pane, or leave one out of its tab. */
export function placesAnothersPane(
  { leafIds, allOfTab }: PlacedPanes,
  runtime: LayoutRuntime,
  reach: Reach
): boolean {
  const placed = leafIds.filter((leafId) => isAnothersPane(leafId, reach))
  if (allOfTab === undefined) {
    return placed.length > 0
  }
  const tab = savedTabs(runtime).find(({ ids }) => ids.includes(allOfTab.split('::')[0]!))
  const there = (tab?.leafIds ?? []).filter((leafId) => isAnothersPane(leafId, reach))
  return placed.toSorted().join() !== there.toSorted().join()
}
