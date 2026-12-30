// Orca Team: a chat's tab is shared, so closing it takes it from everyone's screen while its agent goes on.
// Marking the chat as done stops its agent too.
// Whoever closed it is told so, with the way back.
import { toast } from 'sonner'
import { translate } from '@/i18n/i18n'
import { openDesktopStructuredSession } from '@/lib/agent-session/open/activate-ai-vault-structured-session'
import { shouldRetainStructuredAgentSessionLaunchTab } from '@/lib/agent-session/launch/structured-agent-session-launch-registry'
import { structuredAgentSessionTargetForTab } from '@/runtime/native-chat/session-ownership/structured-agent-session-owner'
import { useAppStore } from '@/store'
import type { RuntimeClientTarget } from '../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import type { Tab } from '../../../../shared/workspace-layout/tab-groups/tab-types'
import { isTeamChat } from './team-terminals'

/** Asked before the close, which forgets what it needs; what it returns tells the person afterwards. */
export function teamChatClosedNotice(tab: Tab, { agentStopped = false } = {}): () => void {
  const target = structuredAgentSessionTargetForTab(useAppStore.getState(), tab)
  if (
    target === null ||
    !isTeamChat(target, tab.entityId) ||
    // Closing a chat that is still starting calls it off.
    shouldRetainStructuredAgentSessionLaunchTab(tab.worktreeId, tab.entityId)
  ) {
    return () => {}
  }
  return () => showNotice(tab, target, agentStopped)
}

function showNotice(tab: Tab, target: RuntimeClientTarget, agentStopped: boolean): void {
  toast(translate('team.chatClosed.title', 'Chat closed for everyone in this project'), {
    // One notice when several tabs are closed together.
    id: 'team-chat-closed',
    description: agentStopped
      ? translate(
          'team.chatClosed.agentStopped',
          'Its agent stopped too. You can also open the chat again from Agent Session History.'
        )
      : translate(
          'team.chatClosed.description',
          'If its agent is working, it keeps going, and the tab comes back when it needs an answer. You can also open the chat again from Agent Session History.'
        ),
    action: {
      label: translate('team.chatClosed.reopen', 'Open Again'),
      onClick: () =>
        void openDesktopStructuredSession(
          {
            kind: 'history',
            structuredSession: { workspaceId: tab.worktreeId, sessionId: tab.entityId },
            agent: tab.agentSessionAgent
          },
          { target }
        )
    }
  })
}
