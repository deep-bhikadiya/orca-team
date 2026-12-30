// Orca Team: keeps who started each terminal and chat, and who each automation belongs to.
import { getActiveRpcAgentSessionId } from '../../runtime/rpc/callers/active-call'
import type { TeamDirectory } from '../authz/team-directory'
import { noteCallerWrote } from '../github/chat-writer'
import type { TeamStoreRemote } from '../store/team-store-ops'
import type { TeamTerminalStart } from '../store/team-store-terminals'
import { setTeamStartRecorder } from './team-attribution'
import { setTeamAutomationRecorder } from './team-automations'
import { setTeamWorkspaceRecorder } from './team-workspaces'

const RETRY_FIRST_MS = 1_000
const RETRY_LONGEST_MS = 60 * 60_000

/** Notes it here at once and in the team's file, which may be full or busy for a while. */
function keepStart(
  directory: TeamDirectory,
  store: Pick<TeamStoreRemote, 'recordTerminalOwner'>,
  { handle, userId, leafId, ...place }: TeamTerminalStart
): void {
  const start = directory.noteTerminalOwner(handle, userId, { ...place, leafId })
  const isLast = (): boolean =>
    directory.terminalOwner(handle)?.id === userId &&
    (leafId === undefined || directory.terminalInPane(leafId) === handle)
  const save = (retryMs: number): void => {
    store.recordTerminalOwner(start).catch((error: unknown) => {
      console.warn('[team] could not record who a terminal belongs to:', error)
      const nextMs = Math.min(retryMs * 2, RETRY_LONGEST_MS)
      setTimeout(() => isLast() && save(nextMs), retryMs).unref()
    })
  }
  save(RETRY_FIRST_MS)
}

export function recordTeamStarts(
  directory: TeamDirectory,
  store: Pick<TeamStoreRemote, 'recordTerminalOwner' | 'appendAudit'>
): void {
  setTeamAutomationRecorder((handle, userId) =>
    keepStart(directory, store, { handle, userId, replace: true })
  )
  setTeamWorkspaceRecorder((made) => keepStart(directory, store, made))
  setTeamStartRecorder((person, { handle, leafId, projectId, askedBy = person.id }) => {
    if (handle) {
      // Someone who can still work in a pane keeps it. Anyone else's goes to whoever starts it again.
      const replace = leafId !== undefined
      keepStart(directory, store, { handle, userId: person.id, leafId, projectId, replace })
      if (getActiveRpcAgentSessionId()) {
        // Another chat's agent made it, so it uses nobody's GitHub before a person writes in it.
        noteCallerWrote(handle)
          .then((settle) => settle(true))
          .catch((error: unknown) => console.warn('[team] could not save a chat writer:', error))
      }
    }
    if (askedBy === null) {
      return
    }
    store
      .appendAudit({
        actorUserId: askedBy,
        action: 'terminal.started',
        targetType: 'user',
        targetId: person.id
      })
      .catch((error: unknown) => console.warn('[team] could not record a terminal start:', error))
  })
}
