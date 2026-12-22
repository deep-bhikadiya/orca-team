// Orca Team: a chat's agent acts as the person who started it, with their projects and accounts. So a
// member reads every chat in their projects but acts only in their own; otherwise they could have a
// colleague's agent do what they may not.
import type { TerminalReach } from './team-terminal-scope'

/** Everything else on a chat changes it, or has its agent do something. */
const READS_CHAT: ReadonlySet<string> = new Set(
  [
    'accountUsage',
    'acknowledgeAttention',
    'commands',
    'continuationContext',
    'conversationOutline',
    'currentRequests',
    'earlierOperations',
    'find',
    'handoffStatus',
    'history',
    'hold',
    'item',
    'liveTextShown',
    'modelCatalog',
    'options',
    'readVisual',
    'readVisualImage',
    'release',
    'reveal',
    'subscribe',
    'subscribeStatus',
    'unsubscribe'
  ].map((name) => `agentSession.${name}`)
)

export function actsInAnothersChat(
  method: string,
  chats: readonly string[],
  member: Pick<TerminalReach, 'isAnothers'>
): boolean {
  return (
    method.startsWith('agentSession.') &&
    !READS_CHAT.has(method) &&
    chats.some((chat) => member.isAnothers(chat))
  )
}
