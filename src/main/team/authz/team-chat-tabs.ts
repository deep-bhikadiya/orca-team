// Orca Team: a chat's tab is one for everyone in the project, so one person closing it must not stop the
// agent others work with. The chat goes on without a tab until someone opens it again.
import { chatIsBeingCreated } from '../../runtime/rpc/methods/structured-sessions/creation/structured-agent-session-creates-under-way'
import { activeTeamDirectory } from './team-directory'

/** `onRecord`: the server knows the chat. Closing one that is still being created calls it off. */
export function teamChatOutlivesTab(sessionId: string, onRecord: boolean): boolean {
  return activeTeamDirectory() !== null && onRecord && !chatIsBeingCreated(sessionId)
}
