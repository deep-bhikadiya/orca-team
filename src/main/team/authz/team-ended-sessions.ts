// Orca Team: calls that end what runs in a pane without naming its terminal: closing a tab or a workspace,
// putting one to sleep, moving a tab to another workspace, deleting a project. A member may not end a colleague's session that way, nor lose one
// that waits in its pane to start again since the server did.
import type { OrcaRuntimeService } from '../../runtime/orca-runtime'
import { parsePaneKey } from '../../../shared/workspace-layout/stable-pane-id'
import { worktreeIdsEqual } from '../../../shared/worktree/id'
import { activeTeamDirectory } from './team-directory'
import { selectorIn } from './team-named-projects'
import { projectOfWorktree } from './team-project-ids'
import { isAnothersPane, savedTabs } from './team-placed-panes'
import type { TerminalReach } from './team-terminal-scope'

type Row = Record<string, unknown>
const isRow = (value: unknown): value is Row => typeof value === 'object' && value !== null
const text = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined)

type NamedTerminals = {
  tabs: string[]
  panes: string[]
  /** Everything in these workspaces, or in these whole projects. */
  worktrees?: string[]
  projects?: string[]
  /** Everything in the tab this terminal is in. */
  tabOf?: string
}

const CLOSES_WORKSPACE: ReadonlySet<string> = new Set([
  'terminal.stop',
  'terminal.stopExact',
  'terminal.closeAll',
  'terminal.sleep',
  'worktree.archive',
  'worktree.sleep'
])
const CLOSES_TAB: ReadonlySet<string> = new Set([
  'session.tabs.close',
  'session.tabs.closeLifecycle'
])
const ENDS_PANE: ReadonlySet<string> = new Set(['closeTabs', 'closePane', 'restartPane', 'sleep'])

/** The sessions a call would end without naming a terminal; null when it ends none that way. */
export function terminalsEndedBy(method: string, params: unknown): NamedTerminals | null {
  if (!isRow(params)) {
    return null
  }
  const worktree = text(selectorIn(params.worktree))
  if (CLOSES_WORKSPACE.has(method)) {
    return { tabs: [], panes: [], worktrees: worktree ? [worktree] : [] }
  }
  if (method === 'worktree.rm') {
    // The worktrees inside this one, named by their folder, go with it.
    const inside = Array.isArray(params.approvedNestedWorktrees)
      ? params.approvedNestedWorktrees.flatMap((nested) => (isRow(nested) ? nested.path : []))
      : []
    const project = projectOfWorktree(worktree)
    const nested = inside.map((path) => `id:${project}::${String(path)}`)
    return { tabs: [], panes: [], worktrees: worktree ? [worktree, ...nested] : [] }
  }
  if (method === 'worktree.teardownMissingTerminals') {
    const gone = Array.isArray(params.worktreeIds) ? params.worktreeIds : []
    return { tabs: [], panes: [], worktrees: gone.map((id) => `id:${String(id)}`) }
  }
  if (method === 'folderWorkspace.delete') {
    return { tabs: [], panes: [], projects: [`folder:${text(params.folderWorkspaceId)}`] }
  }
  if (method === 'repo.rm') {
    return { tabs: [], panes: [], projects: [String(params.repo).replace(/^id:/, '')] }
  }
  if (method === 'terminal.closeTab') {
    return { tabs: [], panes: [], tabOf: text(params.terminal) }
  }
  if (CLOSES_TAB.has(method)) {
    // A phone shows each pane of a tab as a row of its own, and closes only that one.
    const [tabId = '', leafId] = (text(params.tabId) ?? '').split('::')
    return leafId ? { tabs: [], panes: [`${tabId}:${leafId}`] } : { tabs: [tabId], panes: [] }
  }
  return method === 'layout.apply' && isRow(params.command)
    ? endedByLayoutCommand(params.command)
    : null
}

function endedByLayoutCommand(command: Row): NamedTerminals | null {
  if (command.type === 'moveTabToWorkspace') {
    // A terminal goes along with its tab, to a workspace that its person may not have.
    const moved = Array.isArray(command.tabs) ? command.tabs : []
    return { panes: [], tabs: moved.flatMap((tab) => (isRow(tab) ? (text(tab.tabId) ?? []) : [])) }
  }
  // Also when it only records, or forgets, how a pane resumes: that says what runs there, as whoever has the
  // pane. A wake that starts one leaves it its person's.
  const forgets = command.type === 'wake' && command.recordOnly === true
  if (!forgets && !ENDS_PANE.has(String(command.type))) {
    return null
  }
  const list = (value: unknown): string[] => (Array.isArray(value) ? value.map(String) : [])
  const [tabId, leafId, paneKey] = [
    text(command.tabId),
    text(command.leafId),
    text(command.paneKey)
  ]
  const panes = [
    ...list(command.paneKeys),
    ...(paneKey ? [paneKey] : []),
    ...(tabId && leafId ? [`${tabId}:${leafId}`] : [])
  ]
  return {
    panes,
    tabs: panes.length > 0 ? [] : [...list(command.tabIds), ...(tabId ? [tabId] : [])]
  }
}

/** The id a selector spells out, or that of the workspace it finds. */
async function workspaceNamed(selector: string, runtime: OrcaRuntimeService): Promise<string> {
  const id = selector.replace(/^id:/, '')
  if (projectOfWorktree(id) !== undefined) {
    return id
  }
  const { catalog } = runtime.parts
  return (await catalog.showManagedWorktree(selector, undefined, { matchFolders: true })).id
}

const MAX_TERMINALS = 10_000

/** Everywhere: a list of one workspace takes its id only as Orca spells it. */
const terminalsOf = async ({ parts }: OrcaRuntimeService) =>
  (await parts.queries.listTerminals(undefined, MAX_TERMINALS, { includeVisualLayouts: false }))
    .terminals

/** The workspaces that something runs in, as Orca spells their ids. Orca knew each of them when it started that,
 *  while anyone can save a tab under any id, and its list has the saved ones too. */
export async function workspacesInUse(runtime: OrcaRuntimeService): Promise<ReadonlySet<string>> {
  const running = (await terminalsOf(runtime)).filter(({ connected }) => connected)
  return new Set(running.map(({ worktreeId }) => worktreeId))
}

export async function endsAnothersSession(
  named: NamedTerminals,
  runtime: OrcaRuntimeService,
  reach: Pick<TerminalReach, 'isAnothers'>
): Promise<boolean> {
  const directory = activeTeamDirectory()
  const isInProject = (worktreeId: string): boolean =>
    named.projects?.includes(projectOfWorktree(worktreeId) ?? '') === true
  const workspaces = await Promise.all(
    (named.worktrees ?? []).map((selector) => workspaceNamed(selector, runtime))
  )
  const isInWorkspace = (worktreeId: string): boolean =>
    workspaces.some((id) => worktreeIdsEqual(id, worktreeId))
  const running = await terminalsOf(runtime)
  const tabs = new Set(named.tabs)
  if (named.tabOf !== undefined) {
    running.filter(({ handle }) => handle === named.tabOf).forEach(({ tabId }) => tabs.add(tabId))
  }
  const namedPane = named.tabOf && directory?.paneOf(named.tabOf)
  const leaves: string[] = named.panes.flatMap((paneKey) => parsePaneKey(paneKey)?.leafId ?? [])
  for (const tab of savedTabs(runtime)) {
    if (
      tab.ids.some((id) => tabs.has(id)) ||
      (namedPane && tab.leafIds.includes(namedPane)) ||
      isInProject(tab.worktreeId) ||
      isInWorkspace(tab.worktreeId)
    ) {
      tab.ids.forEach((id) => tabs.add(id))
      leaves.push(...tab.leafIds)
    }
  }
  return (
    leaves.some((leafId) => isAnothersPane(leafId, reach)) ||
    running.some(
      ({ handle, tabId, leafId, worktreeId }) =>
        (isInWorkspace(worktreeId) ||
          isInProject(worktreeId) ||
          tabs.has(tabId) ||
          named.panes.includes(`${tabId}:${leafId}`)) &&
        reach.isAnothers(handle)
    )
  )
}
