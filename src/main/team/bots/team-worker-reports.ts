// Orca Team: a bot gives work in a project to a worker, a chat in that project. With separate accounts the worker runs
// under the project's account, which everyone in the project can use. So `orca` there lets a chat report to whoever
// gave it work, and does nothing for a person.
import { parseOrcaSessionAddress } from '#shared/agent-session/identity/orca-session-address'
import type { OrchestrationDb } from '../../runtime/orchestration/db/orchestration-db'
import { orchestrationDbClassLoading } from '../../runtime/orchestration/db/orchestration-db-class'
import type { RpcMethod, RpcStreamingMethod } from '../../runtime/rpc/core'
import type { OrchestrationSubjectKind } from '../../runtime/rpc/methods/orchestration/access/orchestration-method-access'
import {
  assigneeRunId,
  subjectsOf
} from '../../runtime/rpc/methods/orchestration/access/peer-run-access'
import { TeamAdminError } from '../admin/team-admin-service'
import { checkingFirst } from '../authz/team-first-checks'

/** Whether what a report names belongs to the run its chat works in. */
function isInRun(db: OrchestrationDb, kind: OrchestrationSubjectKind, id: string, run: string) {
  switch (kind) {
    case 'run':
      return id === run
    case 'dispatch':
      return db.dispatches.getDispatchContextById(id)?.run_id === run
    case 'task':
      return db.tasks.getTask(id)?.run_id === run
    case 'message':
      return db.inbox.getMessageById(id)?.run_id === run
    case 'party':
      return (
        id === `run:${run}` ||
        (parseOrcaSessionAddress(id) ?? id) === db.runs.getRun(run)?.coordinator_orca_session_id
      )
    // A report that names one of these is refused.
    case 'conversation':
    case 'gate':
    case 'request':
    case 'session':
    case 'worker':
      return false
  }
}

/** The call as this chat makes it: all it names is part of the work it was last given. */
export function withWorkerReports<M extends RpcMethod | RpcStreamingMethod>(
  method: M,
  chat: string
): M {
  const access = method.orchestrationAccess
  if (!access) {
    return method
  }
  return checkingFirst(method, async (params, { runtime }) => {
    // Until its code is loaded the database reads as empty.
    await orchestrationDbClassLoading()
    const db = runtime.parts.orchestration.getExistingOrchestrationDb()
    const run = db && assigneeRunId(db, chat)
    const fields = typeof params === 'object' && params !== null ? Object.entries(params) : []
    const isItsWork = fields.every(([field, value]) => {
      const kind = access.targets[field]
      return (
        value === undefined ||
        (field !== access.server &&
          (!kind || subjectsOf(value).every((id) => db && run && isInRun(db, kind, id, run))))
      )
    })
    if (!run || !isItsWork) {
      throw new TeamAdminError('forbidden', "This isn't part of the work that this chat was given.")
    }
  })
}
