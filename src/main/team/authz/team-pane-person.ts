// Orca Team: who a pane's terminal runs as. A terminal ends with the server's container. Started again in its
// pane it is still its person's, whoever opens the tab first.
import { TEAM_OTHERS_SESSION } from '../../../shared/team/team-records'
import { parsePaneKey } from '../../../shared/workspace-layout/stable-pane-id'
import type { RuntimeParts } from '../../runtime/parts/runtime-part-list'
import { activeTeamDirectory, type TeamDirectory, type TeamDirectoryUser } from './team-directory'
import { projectOfWorktree } from './team-project-ids'

export type TeamPane = {
  worktreeId?: string
  /** The pane's own id, which it keeps when it moves to another tab. */
  leafId?: string
  /** A pane that slept gets its old handle back. */
  preAllocatedHandle?: string
}

export type PaneRuntime = {
  parts: { records: Pick<RuntimeParts['records'], 'getTerminalHandleForPaneKey'> }
}

/** The terminal in a pane, or the one that was there before the server started again. */
export function terminalOfPane(paneKey: string, runtime: PaneRuntime): string | undefined {
  const leafId = parsePaneKey(paneKey)?.leafId
  return (
    runtime.parts.records.getTerminalHandleForPaneKey(paneKey) ??
    (leafId ? activeTeamDirectory()?.terminalInPane(leafId) : undefined)
  )
}

const lastTerminal = (
  directory: TeamDirectory,
  { leafId, preAllocatedHandle }: TeamPane
): string | undefined =>
  (leafId ? directory.terminalInPane(leafId) : undefined) ?? preAllocatedHandle

/** Whether a person may type into what a pane shows or last showed. */
export function mayUsePane(
  directory: TeamDirectory,
  person: TeamDirectoryUser,
  pane: TeamPane
): boolean {
  const terminal = lastTerminal(directory, pane)
  if (person.role !== 'member' || !terminal || !directory.terminalOwner(terminal)) {
    return true
  }
  return ['owner', 'control'].includes(directory.terminalAccess(person.id, terminal) ?? '')
}

/** Whether somebody was recorded for a pane, also one who can't work there any more. */
export const isSomeonesPane = (directory: TeamDirectory, pane: TeamPane): boolean =>
  directory.terminalOwner(lastTerminal(directory, pane) ?? '') !== undefined

/** Whose pane it is, while they can still work there; undefined for one that nobody was recorded for. */
export function personOfPane(
  directory: TeamDirectory,
  pane: TeamPane
): TeamDirectoryUser | undefined {
  const terminal = lastTerminal(directory, pane)
  const person = terminal ? directory.terminalOwner(terminal) : undefined
  const project = projectOfWorktree(pane.worktreeId)
  const works =
    person?.status === 'active' &&
    (project === undefined || directory.activeUserIdsFor(project).includes(person.id))
  return works ? person : undefined
}

/** Who a terminal that `caller` starts in a pane runs as. Someone else's pane is refused, because the caller
 *  could choose what runs in it as that person. */
export function personStartingIn(
  directory: TeamDirectory,
  caller: TeamDirectoryUser,
  pane: TeamPane
): TeamDirectoryUser {
  const person = personOfPane(directory, pane) ?? caller
  // A call that is sent again gets the same handle again, also when it names another pane now.
  const { preAllocatedHandle: handle } = pane
  const before =
    handle && handle !== lastTerminal(directory, pane) ? directory.terminalOwner(handle) : undefined
  if (!mayUsePane(directory, caller, pane) || (before && before.id !== person.id)) {
    throw new Error(TEAM_OTHERS_SESSION)
  }
  return person
}
