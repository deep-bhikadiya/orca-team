// Orca Team: `orca` in a bot's chat acts for the bot's person, not for the server's owner.
import { getStructuredAgentSessionHost } from '../../native-chat/agent-session-wire/host/structured-agent-session-registry'
import type { RpcCallerScope } from '../../runtime/rpc/callers/rpc-caller-scope'
import type { RpcMethod, RpcRequest, RpcStreamingMethod } from '../../runtime/rpc/core'
import { runAsBot } from '../attribution/team-attribution'
import { activeTeamDirectory, isTeamLoading } from '../authz/team-directory'
import { projectOfChat } from '../authz/team-named-projects'
import { STILL_LOADING, teamRefusalCode } from '../authz/team-rpc-gate'
import { doorOfChat } from './team-chat-doors'

type Admitted =
  | { request: RpcRequest; callerScope: RpcCallerScope }
  | { refusal: string; code: ReturnType<typeof teamRefusalCode> }

const refused = (refusal: string): Admitted => ({ refusal, code: teamRefusalCode(refusal) })

/** The chats a command says it runs in. */
function chatsNamed({
  orchestrationCompatibilityEvidence,
  memberCheckChat,
  params
}: RpcRequest): string[] {
  const caller =
    typeof params === 'object' && params !== null && 'callerSessionId' in params
      ? params.callerSessionId
      : undefined
  return [orchestrationCompatibilityEvidence?.agentSessionId, memberCheckChat, caller].filter(
    (chat) => typeof chat === 'string'
  )
}

/**
 * Who a call on one of this server's own sockets is for. Without separate accounts there is one socket for all, and the
 * chat is the command's own word: that keeps a bot to its person's things, but doesn't stop one that is out to lie.
 * With them the chats of each bot and project have a socket of their own, `door`, and the word has to fit it.
 */
export function admitLocalCall(
  request: RpcRequest,
  owner: RpcCallerScope,
  door?: string
): Admitted {
  const directory = activeTeamDirectory()
  const chats = chatsNamed(request)
  // An agent can outlive the server. Until its chat is known here, it would pass for the owner.
  const isStarting = isTeamLoading() || (directory && !getStructuredAgentSessionHost())
  if (isStarting && (door !== undefined || chats.length > 0)) {
    return refused(STILL_LOADING)
  }
  if (door === undefined) {
    const home = directory ? chats.map(projectOfChat).find((it) => directory.isBotHome(it)) : null
    return { request, callerScope: home ? { kind: 'owner', teamBotHome: home } : owner }
  }
  const agentSessionId = request.orchestrationCompatibilityEvidence?.agentSessionId
  if (
    (!agentSessionId && request.method.startsWith('orchestration.')) ||
    chats.some((chat) => doorOfChat(chat) !== door)
  ) {
    return refused('This command has to run in a chat, and to name no other.')
  }
  return {
    // A terminal is never theirs, so one that the command names is somebody else's.
    request: {
      ...request,
      orchestrationCompatibilityEvidence: agentSessionId ? { agentSessionId } : undefined
    },
    callerScope: directory?.isBotHome(door)
      ? { kind: 'owner', teamBotHome: door }
      : { kind: 'owner', teamWorker: agentSessionId ?? '' }
  }
}

/** The call, so that what it starts and writes is the bot's person's. */
export function forItsBot<M extends RpcMethod | RpcStreamingMethod>(
  method: M,
  scope: RpcCallerScope | undefined
): M {
  const home = scope?.kind === 'owner' ? scope.teamBotHome : undefined
  if (!home) {
    return method
  }
  const handler: RpcStreamingMethod['handler'] = (...call) =>
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: a unary handler ignores the extra argument.
    runAsBot(home, () => (method.handler as RpcStreamingMethod['handler'])(...call))
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only the handler is replaced, with one of the same signature.
  return { ...method, handler } as M
}
