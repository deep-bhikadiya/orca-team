import { agentSessionRowId } from '#shared/agent-session/view/structured-agent-session-host-tab-id'
import { hostSnapshotAffirmsAgentSessions } from '#shared/remote-runtime/session-graph/host-session-snapshot-authority'
import type {
  RuntimeMobileSessionTabCloseResult,
  RuntimeMobileSessionTabsResult
} from '#shared/remote-runtime/session-graph/runtime-session-contracts'
import { botOfSession } from '../../../../bots/chats/bot-session-tabs'
import { teamChatCanOutliveTab } from '../../../../team/authz/team-chat-tabs'
import { getStructuredAgentSessionHost } from '../../../../native-chat/agent-session-wire/host/structured-agent-session-registry'
import { structuredSessionCloseSettled } from '../../../orchestration/terminal-authority/structured-sessions/structured-worker-authority'
import { refusedMobileSessionTabClose } from '../../../session-lifecycle/close/mobile-session-tab-close-outcome'
import type { RpcContext } from '../../core'
import { requireStructuredSessionHost } from '../structured-sessions/creation/structured-agent-session-gate'

export async function finishRetiredChatClose(
  context: RpcContext,
  snapshot: RuntimeMobileSessionTabsResult,
  tabId: string,
  sessionId: string
): Promise<RuntimeMobileSessionTabCloseResult> {
  const host = requireStructuredSessionHost(context, sessionId)
  const { runtime } = context
  const { store } = host.deps
  // On a team server a closed tab can leave the chat running, so this is what ends it.
  const outlivesTab = () =>
    teamChatCanOutliveTab(sessionId) && store.isSessionInBackground(sessionId)
  const retired = () =>
    getStructuredAgentSessionHost() === host &&
    store.getConversation(sessionId)?.location.workspaceId === snapshot.worktree &&
    (store.isSessionExplicitlyClosed(sessionId) || outlivesTab()) &&
    runtime.parts.chats.currentLocalStructuredSessionPresentation(sessionId) === null &&
    runtime.parts.chats.chatTabPeople(sessionId).every((person) => person === 'owner') &&
    botOfSession(runtime.parts.bots.records, sessionId) === null
  if (
    agentSessionRowId(sessionId, tabId) !== tabId ||
    !hostSnapshotAffirmsAgentSessions(snapshot) ||
    snapshot.tabs.some(
      (tab) => tab.id === tabId || (tab.type === 'agent-session' && tab.sessionId === sessionId)
    ) ||
    !retired()
  ) {
    return refusedMobileSessionTabClose('retirement-owner')
  }
  if (outlivesTab()) {
    await host.tabs.setSessionTabVisibility(sessionId, false, undefined, {
      check: () => {
        if (!retired()) {
          throw new Error('Chat tab was replaced')
        }
      }
    })
  }
  const stopped = () =>
    !host.reads.agentStarting(sessionId) &&
    !host.reads.startWindingDown(sessionId) &&
    structuredSessionCloseSettled(sessionId)
  if (!stopped()) {
    // Recheck in the session's serialized close, after any concurrent reopen.
    await host.close(sessionId, 'user-close', {
      admit: (work) => work.sessionId === sessionId && retired()
    })
  }
  return retired() && stopped()
    ? { closed: true, retirementConfirmed: true, agentStopped: true }
    : refusedMobileSessionTabClose('unknown-liveness')
}
