// Orca Team: on a team server a conversation from a terminal goes on in a chat, from the phone too.
import {
  aiVaultAgentLabel,
  type AiVaultSession
} from '../../../src/shared/ai-vault/contracts/ai-vault-types'
import {
  adoptsCliConversations,
  hostSupportsCliConversationResume
} from '../../../src/shared/agent-session/view/structured-agent-cli-conversation-adoption'
import { translate } from '../i18n/mobile-i18n'
import { admittedChatAgent, copy, refusalWords } from '../session/mobile-terminal-chat-continuation'
import { resumeMobileStructuredAgentSession } from '../session/native-chat/agent-session/mobile-structured-agent-session-launch'
import { mobileStructuredSessionHref } from '../session/native-chat/agent-session/open-mobile-structured-session'
import type { RpcClient } from '../transport/rpc/rpc-client-contract'

/** The chat that took the conversation over, or why none did. */
export async function resumeHistoryInChat(args: {
  client: RpcClient
  hostId: string
  session: Pick<AiVaultSession, 'agent' | 'sessionId'>
  worktreeId: string
  hostCapabilities: readonly string[] | undefined
  hostUpdate: string
}): Promise<{ href: string } | { message: string }> {
  const { client, worktreeId } = args
  const { agent, sessionId: providerSessionId } = args.session
  if (
    !adoptsCliConversations(agent) ||
    !hostSupportsCliConversationResume(agent, args.hostCapabilities)
  ) {
    return {
      message: translate(
        'agentHistory.panel.noChatTakesOver',
        "A chat can't take over this {{agent}} thread. Use Hand off to agent instead.",
        { agent: aiVaultAgentLabel(agent) }
      )
    }
  }
  let message = copy.tryAgain()
  const chatAgent = await admittedChatAgent(
    client,
    worktreeId,
    { agent, providerSessionId },
    false,
    (reason) => {
      message = reason
    }
  )
  if (!chatAgent) {
    return { message }
  }
  const result = await resumeMobileStructuredAgentSession(client, worktreeId, chatAgent, {
    providerSessionId
  })
  if (result.kind === 'created') {
    return {
      href: mobileStructuredSessionHref(args.hostId, { sessionId: result.sessionId, worktreeId })
    }
  }
  return {
    message:
      result.kind === 'unknown'
        ? copy.unconfirmed()
        : copy.failed(
            refusalWords(result.refusal, result.message || undefined, args.hostUpdate),
            false
          )
  }
}
