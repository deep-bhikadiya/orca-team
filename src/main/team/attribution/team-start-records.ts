// Orca Team: keeps who started each terminal and chat, and who each automation belongs to.
import { getActiveRpcAgentSessionId } from '../../runtime/rpc/callers/active-call'
import type { TeamDirectory } from '../authz/team-directory'
import { noteCallerWrote } from '../github/chat-writer'
import type { TeamStoreRemote } from '../store/team-store-ops'
import { setTeamStartRecorder } from './team-attribution'
import { setTeamAutomationRecorder } from './team-automations'

export function recordTeamStarts(
  directory: TeamDirectory,
  store: Pick<TeamStoreRemote, 'recordTerminalOwner' | 'appendAudit'>
): void {
  setTeamAutomationRecorder((handle, userId) => {
    directory.noteTerminalOwner(handle, userId, true)
    store
      .recordTerminalOwner({ handle, userId, replace: true })
      .catch((error: unknown) => console.warn('[team] could not record an automation:', error))
  })
  setTeamStartRecorder((person, handle) => {
    if (handle) {
      directory.noteTerminalOwner(handle, person.id)
      store
        .recordTerminalOwner({ handle, userId: person.id })
        .catch((error: unknown) => console.warn('[team] could not record a terminal owner:', error))
      if (getActiveRpcAgentSessionId()) {
        // Another chat's agent made it, so it uses nobody's GitHub before a person writes in it.
        noteCallerWrote(handle)
          .then((settle) => settle(true))
          .catch((error: unknown) => console.warn('[team] could not save a chat writer:', error))
      }
    }
    store
      .appendAudit({
        actorUserId: person.id,
        action: 'terminal.started',
        targetType: 'user',
        targetId: person.id
      })
      .catch((error: unknown) => console.warn('[team] could not record a terminal start:', error))
  })
}
