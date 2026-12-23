// Orca Team: a chat without a tab shows nowhere, so its tab comes back for everyone in the project once its
// agent needs an answer. Otherwise the agent would wait unseen.
import { botOfSession } from '../../bots/bot-session-tabs'
import { getStructuredAgentSessionHost } from '../../native-chat/agent-session-wire/host/structured-agent-session-registry'
import type { OrcaRuntimeService } from '../../runtime/orca-runtime'
import { publishChatTabInBackground } from '../../runtime/session-tabs/chat/background-chat-tab-publication'
import type { AgentSessionStatusSummary } from '../../../shared/agent-session/agent-session-wire'
import { activeTeamDirectory } from './team-directory'

/** Chats that already waited: closing the tab of one is a choice, and must not bring it right back. */
const waiting = new Set<string>()

export function showTeamChatThatWaits(
  runtime: Pick<
    OrcaRuntimeService,
    'publishStructuredAgentSessionTab' | 'chatTabPersonOf' | 'bots'
  >,
  { sessionId, status, awaitsAnswer }: AgentSessionStatusSummary
): void {
  if (!activeTeamDirectory()) {
    return
  }
  if (status !== 'attention' && !awaitsAnswer) {
    waiting.delete(sessionId)
    return
  }
  if (waiting.has(sessionId)) {
    return
  }
  waiting.add(sessionId)
  const host = getStructuredAgentSessionHost()
  // A bot shows such a chat in its Activity.
  if (
    !host?.deps.store.isSessionInBackground(sessionId) ||
    botOfSession(runtime.bots, sessionId, host)
  ) {
    return
  }
  void publishChatTabInBackground(runtime, host, sessionId).catch((error: unknown) => {
    waiting.delete(sessionId)
    console.warn('[team] could not show a chat that needs an answer:', error)
  })
}
