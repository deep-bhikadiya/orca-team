// Orca Team: a chat's tab is one for everyone in the project, so one person closing it must not stop an
// agent at work. The chat goes on without a tab until someone opens it again.
import { agentChildWorkLiveness } from '../../../shared/agent-status/child-work/agent-status-child-work-liveness'
import { getStructuredAgentSessionHost } from '../../native-chat/agent-session-wire/host/structured-agent-session-registry'
import { chatIsBeingCreated } from '../../runtime/rpc/methods/structured-sessions/creation/structured-agent-session-creates-under-way'
import { activeTeamDirectory } from './team-directory'

/** Closing a chat that is still being created calls it off. */
export function teamChatCanOutliveTab(sessionId: string): boolean {
  return activeTeamDirectory() !== null && !chatIsBeingCreated(sessionId)
}

/** `onRecord`: the server knows the chat. An idle one is closed for good, or its agent would keep its memory
 *  and a chat nobody wants any more would go on by itself after a usage limit. */
export function teamChatOutlivesTab(sessionId: string, onRecord: boolean): boolean {
  return onRecord && teamChatCanOutliveTab(sessionId) && agentIsAtWork(sessionId)
}

/** Working, starting, waiting for an answer, or with work of its own running in the background. */
function agentIsAtWork(sessionId: string): boolean {
  const host = getStructuredAgentSessionHost()
  const summary = host?.readStatusSummary(sessionId)
  return (
    summary?.status === 'working' ||
    summary?.status === 'attention' ||
    summary?.awaitsAnswer === true ||
    agentChildWorkLiveness(summary?.children ?? summary?.backgroundTasks) !== null ||
    host?.reads.agentStarting(sessionId) === true
  )
}
