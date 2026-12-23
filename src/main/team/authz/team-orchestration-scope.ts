// Orca Team: work that agents hand to each other. Calls about it name runs, tasks and dispatches, or an
// agent's address, never a project, so a member reaches it only through a session they may see.
import type { OrcaRuntimeService } from '../../runtime/orca-runtime'
import type { RpcMethod, RpcStreamingMethod } from '../../runtime/rpc/core'
import type { OrchestrationSubjectKind } from '../../runtime/rpc/methods/orchestration/access/orchestration-method-access'
import { subjectsOf } from '../../runtime/rpc/methods/orchestration/access/peer-run-access'
import { WORKER_SETTLED_STATES } from '../../runtime/orchestration/terminal-authority/release/worker-terminal-ownership'
import { parseOrcaSessionAddress } from '../../../shared/agent-session/identity/orca-session-address'
import { isStructuredWorkerHandle } from '../../../shared/orchestration/workers/structured-worker-handle'
import { isTerminalHandle } from '../../../shared/terminal/terminal-handle-prefix'
import { TeamAdminError } from '../admin/team-admin-service'
import { agentReach } from './team-named-projects'
import { projectOfWorkspaceKey, projectOfWorktree } from './team-project-ids'
import type { SessionReach } from './team-session-content'
import type { TerminalReach } from './team-terminal-scope'

type WorkReach = SessionReach & Pick<TerminalReach, 'isAnothers'>
type Row = Record<string, unknown>
const isRow = (value: unknown): value is Row => typeof value === 'object' && value !== null

/** These act on everyone's work at once. */
const WHOLE_SERVER: ReadonlySet<string> = new Set([
  'orchestration.reset',
  'orchestration.run',
  'orchestration.runStop'
])
/** These also stop every helper under the worker they name. */
const STOPS_HELPERS: ReadonlySet<string> = new Set([
  'orchestration.workerStop',
  'orchestration.workerDockStop'
])
/** Orca declares these only as its own server's business, whether they read or change something. All others
 *  so declared count as changing: they open or stop a worker, or add to a Run. */
const LOCAL_READS: ReadonlySet<string> = new Set([
  'orchestration.federationFleetSnapshot',
  'orchestration.federationPull',
  'orchestration.federationRead',
  'orchestration.federationReadOutput',
  'orchestration.federationShow',
  'orchestration.partyLocation',
  'orchestration.workerApprovalsSubscribe',
  'orchestration.workerDockRead',
  'orchestration.workerDockResult',
  'orchestration.workerDockSubscribe',
  'orchestration.workerTranscript'
])
const OTHERS_WORK = "This belongs to another person's session. Ask a team admin for access."

type Subject = readonly [kind: OrchestrationSubjectKind, id: string]

function subjectsNamed(method: RpcMethod | RpcStreamingMethod, params: unknown): Subject[] {
  if (!isRow(params)) {
    return []
  }
  const { targets = {}, caller, callerPane } = method.orchestrationAccess ?? {}
  const fields: Record<string, OrchestrationSubjectKind | undefined> = {
    dispatchId: 'dispatch',
    dispatchIds: 'dispatch',
    ...(caller ? { [caller]: 'party' } : {}),
    ...(callerPane ? { [callerPane]: 'worker' } : {}),
    ...targets
  }
  return Object.entries(fields).flatMap(([field, kind]) =>
    kind ? subjectsOf(params[field]).map((id): Subject => [kind, id]) : []
  )
}

/** The helpers under a worker, at any depth, that a stop would still reach. */
function runningHelpers(
  db: ReturnType<OrcaRuntimeService['getExistingOrchestrationDb']>,
  dispatchId: string
): Subject[] {
  return (db?.listHelperDispatchIds(dispatchId) ?? []).flatMap((id): Subject[] => {
    const state = db?.getWorkerDispatch(id)?.state
    const settled = state !== undefined && WORKER_SETTLED_STATES.includes(state)
    return [...(settled ? [] : [['dispatch', id] as const]), ...runningHelpers(db, id)]
  })
}

/** Whether a member may see, or drive, what an id names. One that names nothing here is left to the call. */
export function workReach(runtime: OrcaRuntimeService, member: WorkReach, drives: boolean) {
  const db = runtime.getExistingOrchestrationDb()
  const terminal = (handle: string | null | undefined): boolean => {
    const access = member.terminal(handle ?? undefined)
    return access !== null && !(drives && access === 'view')
  }
  const agent = async (
    handle: string | null,
    paneKey: string | null,
    sessionId: string | null
  ): Promise<boolean> =>
    terminal(handle) ||
    (paneKey !== null && terminal(runtime.getTerminalHandleForPaneKey(paneKey))) ||
    (sessionId !== null && (await agentReach(sessionId, runtime, member, drives)) === 'theirs')
  const run = async (id: string | undefined): Promise<boolean> => {
    const row = id === undefined ? undefined : db?.getRun(id)
    return (
      !row ||
      (await agent(
        row.coordinator_handle,
        row.coordinator_pane_key,
        row.coordinator_orca_session_id
      ))
    )
  }
  const inTheirProject = (worktreeId: string | null | undefined): boolean =>
    !worktreeId || member.has(projectOfWorkspaceKey(worktreeId) ?? projectOfWorktree(worktreeId))
  const dispatch = async (id: string): Promise<boolean> => {
    const row = db?.getDispatchContextById(id)
    if (!row) {
      return inTheirProject(db?.getRemoteDispatchAttachment(id)?.worktree_id)
    }
    const { assignee_handle: assignee } = row
    // Its terminal is a person's own: who started the work may follow it, not type into or stop it.
    const terminalDecides =
      drives &&
      assignee !== null &&
      isTerminalHandle(assignee) &&
      !isStructuredWorkerHandle(assignee)
    return (
      inTheirProject(db?.getWorkerDispatch(id)?.worktree_id) &&
      ((await agent(assignee, row.assignee_pane_key, row.assignee_orca_session_id)) ||
        (!terminalDecides &&
          ((await agent(row.creator_handle, row.creator_pane_key, row.creator_orca_session_id)) ||
            (await run(row.run_id)))))
    )
  }
  const party = async (address: string): Promise<boolean> => {
    if (address.startsWith('run:')) {
      return run(address.slice('run:'.length))
    }
    if (address.startsWith('dispatch:')) {
      return dispatch(address.slice('dispatch:'.length))
    }
    // A group reaches agents of other people.
    if (address.startsWith('@')) {
      return false
    }
    if (isTerminalHandle(address)) {
      return terminal(address)
    }
    const pane = runtime.getTerminalHandleForPaneKey(address)
    return pane
      ? terminal(pane)
      : (await agentReach(parseOrcaSessionAddress(address) ?? address, runtime, member, drives)) !==
          'others'
  }
  return async ([kind, id]: Subject): Promise<boolean> => {
    switch (kind) {
      case 'run':
        return run(id)
      case 'dispatch':
        return dispatch(id)
      case 'task':
        return run(db?.getTask(id)?.run_id)
      case 'message':
        return run(db?.getMessageById(id)?.run_id)
      case 'gate':
        return run(db?.getGate(id)?.run_id)
      case 'worker':
      case 'session':
      case 'party':
        return party(id)
      // Kept per caller already.
      case 'request':
      case 'conversation':
        return true
    }
  }
}

/** Runs an orchestration call only for work the member may reach; any other method as it is. */
export function withTeamOrchestration<M extends RpcMethod | RpcStreamingMethod>(
  method: M,
  member: WorkReach
): M {
  if (!method.name.startsWith('orchestration.')) {
    return method
  }
  const handler: RpcStreamingMethod['handler'] = async (params, context, emit) => {
    const { runtime } = context
    if (WHOLE_SERVER.has(method.name)) {
      throw new TeamAdminError('forbidden', 'Only the owner and admins can do this.')
    }
    const named = subjectsNamed(method, params)
    const lists = method.name === 'orchestration.runList'
    if (method.orchestrationAccess?.collection && named.length === 0 && !lists) {
      throw new TeamAdminError('forbidden', 'Name one of your own runs or sessions.')
    }
    const kind = method.orchestrationAccess?.kind
    const drives = kind === 'writes' || (kind === 'localOnly' && !LOCAL_READS.has(method.name))
    const reaches = workReach(runtime, member, drives)
    const db = STOPS_HELPERS.has(method.name) ? runtime.getExistingOrchestrationDb() : null
    const stopped = named.flatMap(([kind, id]) =>
      kind === 'dispatch' ? runningHelpers(db, id) : []
    )
    for (const subject of [...named, ...stopped]) {
      if (!(await reaches(subject))) {
        throw new TeamAdminError('forbidden', OTHERS_WORK)
      }
    }
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: a unary handler ignores the extra argument.
    const result: unknown = await (method.handler as RpcStreamingMethod['handler'])(
      params,
      context,
      emit
    )
    if (!lists || !isRow(result) || !Array.isArray(result.runs)) {
      // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the method's own result.
      return result as undefined
    }
    const runs: unknown[] = []
    for (const run of result.runs) {
      if (isRow(run) && typeof run.id === 'string' && (await reaches(['run', run.id]))) {
        runs.push(run)
      }
    }
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the method's own result with fewer rows.
    return { ...result, runs } as unknown as undefined
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only the handler is replaced, with one of the same signature.
  return { ...method, handler } as M
}
