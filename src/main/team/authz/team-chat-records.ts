// Orca Team: everyone with a project approves and deletes in its chats, so the activity log says who did.
import type { StructuredAgentSessionHost } from '../../native-chat/agent-session-wire/host/structured-agent-session-host'
import { getStructuredAgentSessionHost } from '../../native-chat/agent-session-wire/host/structured-agent-session-registry'
import { structuredMailboxCustody } from '../../runtime/orchestration/mailbox/routing/structured-session-mail-target'
import { readChatWorkerPrompt } from '../../runtime/orchestration/workers/approvals/chat-worker-approval-prompt'
import type { RpcCallerScope } from '../../runtime/rpc/callers/rpc-caller-scope'
import {
  isStreamingMethod,
  type RpcContext,
  type RpcMethod,
  type RpcStreamingMethod
} from '../../runtime/rpc/core'
import { isPersonCaller } from '../../runtime/rpc/methods/orchestration/access/worker-approval-access'
import { structuredCallerFor } from '../../runtime/rpc/methods/structured-sessions/creation/structured-agent-session-gate'
import { requireTeamRuntime, resolveTeamActor } from '../admin/team-runtime'
import { activeTeamDirectory } from './team-directory'
import { namedInCall, projectOfChat } from './team-named-projects'
import { projectOfWorkspaceKey, projectOfWorktree } from './team-project-ids'

type Row = Record<string, unknown>
const isRow = (value: unknown): value is Row => typeof value === 'object' && value !== null

type Call = { chat: string; params: Row; context: RpcContext; since: number }

type Recorded = {
  action: string
  happened: (call: Call, result: Row) => boolean | Promise<boolean>
  /** For a call that names no chat. */
  projectOf?: (call: Call) => string | undefined
}

const RECORDED: ReadonlyMap<string, Recorded> = new Map([
  ['agentSession.respondToApproval', { action: 'chat.approved', happened: approved }],
  [
    // A worker's request, answered in the chat that gave it the work.
    'orchestration.approvalAnswer',
    { action: 'chat.approved', happened: approvedForWorker, projectOf: projectOfWorker }
  ],
  [
    'agentSession.delete',
    { action: 'chat.deleted', happened: (_call: Call, result: Row) => result.outcome === 'deleted' }
  ]
])

/** Whether this very answer let the agent go on. Picking what somebody picked before is answered with ok
 *  too, but with the resolution of whoever was first. */
async function approved({ chat, params, context, since }: Call, result: Row): Promise<boolean> {
  const made = isRow(result.value) ? result.value.resolution : undefined
  if (
    result.ok !== true ||
    result.replayed === true ||
    !isRow(made) ||
    made.resolvedBy !== structuredCallerFor(context).callerKey ||
    typeof made.resolvedAt !== 'number' ||
    made.resolvedAt < since
  ) {
    return false
  }
  const chosen = await chosenIntent(getStructuredAgentSessionHost(), chat, params)
  return !chosen?.startsWith('reject')
}

async function approvedForWorker({ params, context, since }: Call): Promise<boolean> {
  if (params.decision === 'deny' || !isPersonCaller(context)) {
    return false
  }
  const worker = structuredMailboxCustody(
    `dispatch:${String(params.dispatch)}`,
    context.runtime.parts.orchestration.getExistingOrchestrationDb()
  )
  // One in a terminal takes only one answer. A chat also says ok to the same answer again.
  const prompt =
    typeof worker === 'object'
      ? await readChatWorkerPrompt(worker.sessionId, String(params.prompt)).catch(() => null)
      : null
  const at = prompt?.body.resolution.resolvedAt
  return typeof at !== 'number' || at >= since
}

function projectOfWorker({ params, context }: Call): string | undefined {
  const workspace = context.runtime.parts.orchestration
    .getExistingOrchestrationDb()
    ?.workerDispatches.getWorkerDispatch(String(params.dispatch))?.worktree_id
  return workspace ? (projectOfWorkspaceKey(workspace) ?? projectOfWorktree(workspace)) : undefined
}

async function chosenIntent(
  host: StructuredAgentSessionHost | null,
  chat: string,
  { itemId, optionId }: Row
): Promise<string | undefined> {
  // Unreadable, it is recorded: better one entry too many than an approval nobody sees.
  const body = await host?.reads.approvalPrompt(chat, String(itemId)).then(
    (item) => item?.body,
    () => undefined
  )
  return body?.kind === 'approval'
    ? body.options.find(({ id }) => id === optionId)?.intent
    : undefined
}

/** The call, for whoever makes it: a member, an admin or the owner. */
export function withChatRecords<M extends RpcMethod | RpcStreamingMethod>(
  method: M,
  scope: RpcCallerScope | undefined
): M {
  const recorded = RECORDED.get(method.name)
  if (!recorded || !activeTeamDirectory() || isStreamingMethod(method)) {
    return method
  }
  const handler: RpcMethod['handler'] = async (params, context) => {
    const [chat = ''] = namedInCall(method.name, params).chats
    const call: Call = { chat, params: isRow(params) ? params : {}, context, since: Date.now() }
    // Asked first: a deleted chat has no project any more.
    const projectId = recorded.projectOf ? recorded.projectOf(call) : projectOfChat(chat)
    const result: unknown = await method.handler(params, context)
    try {
      if (isRow(result) && (await recorded.happened(call, result))) {
        await record(recorded.action, projectId, scope)
      }
    } catch (error) {
      // It is done either way.
      console.warn('[team] could not record what was done in a chat:', error)
    }
    return result
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only a unary method's handler is replaced, with one of the same signature.
  return { ...method, handler } as M
}

async function record(
  action: string,
  projectId: string | undefined,
  scope: RpcCallerScope | undefined
): Promise<void> {
  const team = requireTeamRuntime()
  const actor = await resolveTeamActor(team, scope)
  await team.store.appendAudit({ actorUserId: actor.id, action, detail: { projectId } })
}
