// Orca Team: a pane can wait in a tab with what its maker chose for it, and starts when someone opens the tab. So it
// is its maker's before anything runs in it. A pane that nobody has yet, such as one from before the server noted
// whose they are, becomes that of whoever says what it goes on with.
import { randomUUID } from 'node:crypto'
import type { RpcMethod, RpcStreamingMethod } from '../../runtime/rpc/core'
import type { OrcaRuntimeService } from '../../runtime/orca-runtime'
import { parsePaneKey } from '../../../shared/workspace-layout/stable-pane-id'
import { activeTeamDirectory } from '../authz/team-directory'
import { terminalOfPane } from '../authz/team-pane-person'
import { savedTabs } from '../authz/team-placed-panes'
import { projectOfWorkspaceKey, projectOfWorktree } from '../authz/team-project-ids'
import { notePaneMaker } from './team-attribution'

type Row = Record<string, unknown>
const isRow = (value: unknown): value is Row =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const rows = (value: unknown): Row[] => (Array.isArray(value) ? value.filter(isRow) : [])

/** Only on Windows can a tab choose its shell. Elsewhere the choice is left out. */
function withoutShell(tab: Row): Row {
  if (process.platform === 'win32' || !isRow(tab.creation)) {
    return tab
  }
  const { shellOverride: _shell, ...creation } = tab.creation
  return { ...tab, creation }
}

/** The command as it is carried out: with an id for each new pane, so that it is known before the pane is there. */
function asCarriedOut(command: Row): Row {
  switch (command.type) {
    case 'createTerminalTab':
      return withoutShell(command)
    case 'applyDefaultTabs':
      return { ...command, tabs: rows(command.tabs).map(withoutShell) }
    case 'splitPane':
      return { ...command, newLeafId: command.newLeafId ?? randomUUID() }
    default:
      return command
  }
}

/** The panes that the caller fills and that are nobody's yet. */
function unclaimedPanes(command: Row, runtime: OrcaRuntimeService): string[] {
  const made = {
    createTerminalTab: [command.leafId],
    applyDefaultTabs: rows(command.tabs).map(({ leafId }) => leafId),
    splitPane: [command.newLeafId]
  }[String(command.type)]
  if (made) {
    const directory = activeTeamDirectory()
    const there = new Set(savedTabs(runtime).flatMap(({ leafIds }) => leafIds))
    return made
      .map(String)
      .filter((leafId) => !there.has(leafId) && directory?.terminalInPane(leafId) === undefined)
  }
  return command.type === 'sleep'
    ? rows(command.records).flatMap(({ paneKey }) => {
        const pane = parsePaneKey(String(paneKey))
        const terminal = terminalOfPane(String(paneKey), runtime)
        const isTaken = terminal && activeTeamDirectory()?.terminalOwner(terminal)
        return pane && !isTaken ? [pane.leafId] : []
      })
    : []
}

export function withPaneMakers<M extends RpcMethod | RpcStreamingMethod>(method: M): M {
  if (method.name !== 'layout.apply' || !activeTeamDirectory()) {
    return method
  }
  const handler: RpcStreamingMethod['handler'] = async (params, context, emit) => {
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: a unary handler ignores the extra argument.
    const run = method.handler as RpcStreamingMethod['handler']
    if (!isRow(params) || !isRow(params.command)) {
      return run(params, context, emit)
    }
    const command = asCarriedOut(params.command)
    const workspace = String(command.workspace)
    const project = projectOfWorkspaceKey(workspace) ?? projectOfWorktree(workspace)
    // First, because a colleague can open the pane as soon as it is there.
    unclaimedPanes(command, context.runtime).forEach((leafId) => notePaneMaker(leafId, project))
    return run({ ...params, command }, context, emit)
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only the handler is replaced, with one of the same signature.
  return { ...method, handler } as M
}
