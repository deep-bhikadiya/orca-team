// Orca Team: after a restart the server offers to continue the work it cut, everyone's in one list.
// A member sees and answers the offers of chats they may continue. Terminal workers stay with the
// owner and admins: an offer names its worker's task, not whose terminal it ran in.
import type { RpcContext, RpcMethod, RpcStreamingMethod } from '../../runtime/rpc/core'
import { requireInstalledStructuredHost } from '../../runtime/rpc/methods/structured-sessions/creation/structured-agent-session-gate'
import { structuredAgentsReadBy } from '../../runtime/rpc/methods/structured-sessions/structured-agent-session-policy'
import { actsInAnothersChat } from './team-chat-scope'
import { projectOfChat } from './team-named-projects'
import type { SessionReach } from './team-session-content'
import type { TerminalReach } from './team-terminal-scope'

type Row = Record<string, unknown>
const isRow = (value: unknown): value is Row => typeof value === 'object' && value !== null

type OfferReach = Pick<SessionReach, 'has'> & Pick<TerminalReach, 'isAnothers'>
type IsMine = (sessionId: unknown) => boolean

const DISMISS = 'agentSession.restartResumableDismiss'
/** These act on every offer when the call names none. */
const ACTS: ReadonlySet<string> = new Set([
  DISMISS,
  'agentSession.restartContinue',
  'agentSession.restartResume'
])
const ANSWERS: ReadonlySet<string> = new Set([
  ...ACTS,
  'agentSession.restartResumable',
  'agentSession.restartLaunchSettled'
])

/** The call's params, naming only the member's own offers. */
async function admitRestartIds(
  method: string,
  params: unknown,
  context: RpcContext,
  mine: IsMine
): Promise<unknown> {
  // Whose a chat is can only be told once the host is there.
  const host = await requireInstalledStructuredHost(context)
  if (isRow(params) && Array.isArray(params.sessionIds)) {
    return { ...params, sessionIds: params.sessionIds.filter(mine) }
  }
  const audience = structuredAgentsReadBy(context, host.knownAgentIds())
  const offered = [
    ...(await host.restartResume.list(audience)),
    // Continuing without ids leaves failed ones alone; dismissing clears them too.
    ...(method === DISMISS ? await host.restartResume.listFailures(audience) : [])
  ].map((row) => row.sessionId)
  return { ...(isRow(params) ? params : {}), sessionIds: [...new Set(offered)].filter(mine) }
}

/** Every list in these answers holds chat ids, or rows with one. */
function narrowRestartRows(result: unknown, mine: IsMine): unknown {
  return isRow(result)
    ? Object.fromEntries(
        Object.entries(result).map(([field, entry]) => [
          field,
          Array.isArray(entry)
            ? entry.filter((item: unknown) => mine(isRow(item) ? item.sessionId : item))
            : entry
        ])
      )
    : result
}

/** Runs a restart offer call for the member's own chats only; any other method as it is. */
export function withTeamRestartOffers<M extends RpcMethod | RpcStreamingMethod>(
  method: M,
  member: OfferReach
): M {
  if (!ANSWERS.has(method.name)) {
    return method
  }
  const mine: IsMine = (id) =>
    typeof id === 'string' &&
    member.has(projectOfChat(id)) &&
    !actsInAnothersChat(method.name, [id], member)
  const handler: RpcStreamingMethod['handler'] = async (params, context, emit) => {
    const admitted = ACTS.has(method.name)
      ? await admitRestartIds(method.name, params, context, mine)
      : params
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: a unary handler ignores the extra argument.
    const run = method.handler as RpcStreamingMethod['handler']
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the method's own result with fewer rows.
    return narrowRestartRows(await run(admitted, context, emit), mine) as undefined
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only the handler is replaced, with one of the same signature.
  return { ...method, handler } as M
}
