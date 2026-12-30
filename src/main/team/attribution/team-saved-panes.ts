// Orca Team: opening a tab starts its terminal again when it ended with the server's container. What runs is
// what the server saved, so it runs as the pane's person, whoever opened the tab and even when nobody did.
import type { AgentProviderSessionMetadata } from '../../../shared/agent-session/lifecycle/agent-session-resume'
import { isPathInsideOrEqual } from '../../../shared/file-access/cross-platform-path'
import { parsePaneKey } from '../../../shared/workspace-layout/stable-pane-id'
import { splitWorktreeIdForFilesystem } from '../../../shared/worktree/id'
import { activeTeamDirectory, teamDirectoryOnceStarted } from '../authz/team-directory'
import { mayUsePane, personOfPane } from '../authz/team-pane-person'
import {
  currentTeamPerson,
  isSomeoneActing,
  refuseWithoutItsPerson,
  runForPanePerson
} from './team-attribution'

/** `start` hears whether the opener may use the pane, and so say anything about what runs in it. */
export async function startSavedPane<T>(
  pane: { worktreeId: string; leafId: string },
  start: (opener: { mayUse: boolean }) => Promise<T>
): Promise<T> {
  // The server starts panes by itself when it starts, before it knows its team.
  const directory = await teamDirectoryOnceStarted()
  if (!directory) {
    return start({ mayUse: true })
  }
  await directory.ready
  const person = personOfPane(directory, pane)
  if (!person) {
    refuseWithoutItsPerson(directory, pane)
    return start({ mayUse: true })
  }
  const opener = currentTeamPerson(directory)
  const mayUse = opener !== undefined && mayUsePane(directory, opener, pane)
  const openedBy = mayUse && isSomeoneActing() ? opener.id : null
  return runForPanePerson(person.id, openedBy, () => start({ mayUse }))
}

type SavedAgent = { launchConfig?: unknown; providerSession: AgentProviderSessionMetadata }
type SavedIn = { paneKey: string | null; worktreeId: string }

/** Whether an agent may go on with the settings saved for a pane. Its person chose them, so it only runs with
 *  them as that person: not as a colleague who goes on with the conversation elsewhere, and not as whoever has
 *  the pane since. `inPlace`: it goes on in that pane, and so as the pane's person while they work there. */
function mayTakeSettings(paneKey: string | null, inPlace?: { worktreeId: string }): boolean {
  const directory = activeTeamDirectory()
  const leafId = parsePaneKey(paneKey ?? '')?.leafId
  const terminal = leafId ? directory?.terminalInPane(leafId) : undefined
  const person = terminal ? directory?.terminalOwner(terminal) : undefined
  if (!directory || !leafId || !person) {
    return true
  }
  const runsAs =
    (inPlace && personOfPane(directory, { ...inPlace, leafId })) ?? currentTeamPerson(directory)
  return runsAs?.id === person.id && !directory.wasAnothersPane(leafId)
}

/** The pane to read an agent's settings from; null when they are not for the caller. */
export const paneWithSettings = (paneKey: string | null): string | null =>
  paneKey !== null && mayTakeSettings(paneKey) ? paneKey : null

/** What a saved agent goes on with in a new pane of the caller's: all of it, or only its conversation. */
export function savedForCaller<T extends SavedAgent>(
  saved: T,
  { paneKey, worktreeId }: SavedIn
): T {
  return mayTakeSettings(paneKey) ? saved : onlyConversation(saved, worktreeId)
}

/** Whether an agent that starts in its own pane again may take the settings that pane last ran with. */
export const mayKeepPaneSettings = ({ paneKey, worktreeId }: SavedIn): boolean =>
  mayTakeSettings(paneKey, { worktreeId })

/** The same for one that goes on in its own pane. */
export function savedForPane<T extends SavedAgent>(saved: T, pane: SavedIn): T {
  return mayKeepPaneSettings(pane) ? saved : onlyConversation(saved, pane.worktreeId)
}

function onlyConversation<T extends SavedAgent>(saved: T, worktreeId: string): T {
  const { permissionMode: _mode, cwd, ...conversation } = saved.providerSession
  const workspace = splitWorktreeIdForFilesystem(worktreeId)?.worktreePath
  // The agent finds its conversation from the folder it ran in.
  const isInside =
    cwd && workspace && isPathInsideOrEqual(workspace, cwd) && !cwd.split(/[\\/]/).includes('..')
  return {
    ...saved,
    launchConfig: undefined,
    providerSession: isInside ? { ...conversation, cwd } : conversation
  }
}

/** An agent that worked for another one in a terminal, and comes back in a new one after a restart. It stays the
 *  person's whose terminal it had, whether the server brings it back by itself or somebody pressed Resume. */
export function startWorkerAgain<S extends SavedAgent, T>(
  session: S,
  worker: { pane_key: string | null; worktree_id: string | null } | undefined,
  start: (session: S) => Promise<T>
): Promise<T> {
  const leafId = parsePaneKey(worker?.pane_key ?? '')?.leafId
  if (!worker?.worktree_id || !leafId) {
    return start(session)
  }
  const { pane_key: paneKey, worktree_id: worktreeId } = worker
  return startSavedPane({ worktreeId, leafId }, () =>
    start(savedForCaller(session, { paneKey, worktreeId }))
  )
}
