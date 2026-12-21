// Orca Team: the runtime's one team store worker, started on first use and released when idle.
import { spawnWorkerThread } from '../../worker-threads/worker-thread-spawn'
import {
  currentWorkerEntryLayout,
  resolveWorkerThreadEntryPath
} from '../../worker-threads/worker-thread-entry-path'
import { WorkerThreadRequestQueue } from '../../worker-threads/worker-thread-request-queue'
import type {
  WorkerRequestTransport,
  WorkerThreadFactory
} from '../../worker-threads/worker-thread-transport'
import { TeamStoreError } from './team-store-error'
import { TEAM_STORE_OPS, type TeamStoreRemote } from './team-store-ops'
import type { TeamStoreWorkerRequest, TeamStoreWorkerResponse } from './team-store-worker-protocol'

const WORKER_ENTRY_FILENAME = 'team-store-worker-entry.js'
const OPERATION_TIMEOUT_MS = 10_000
const IDLE_TEARDOWN_MS = 60_000
const MAX_QUEUED_CALLS = 200

function spawnTeamStoreWorker(): WorkerRequestTransport {
  return spawnWorkerThread(
    resolveWorkerThreadEntryPath(currentWorkerEntryLayout(__dirname), WORKER_ENTRY_FILENAME),
    { name: 'orca-team-store' }
  )
}

export class TeamStoreWorkerClient {
  private readonly queue: WorkerThreadRequestQueue<TeamStoreWorkerRequest, TeamStoreWorkerResponse>

  constructor(
    factory: WorkerThreadFactory = spawnTeamStoreWorker,
    private readonly timeoutMs = OPERATION_TIMEOUT_MS
  ) {
    this.queue = new WorkerThreadRequestQueue({
      name: 'orca-team-store',
      factory,
      idleTeardownMs: IDLE_TEARDOWN_MS,
      maxConsecutiveDeaths: 2,
      queueCap: {
        maxQueuedCalls: MAX_QUEUED_CALLS,
        describeFull: (request) => `too many waiting team store calls, ${request.op} refused`
      },
      // A timed-out transaction can still be inside SQLite; never start a second worker beside it.
      awaitRetirement: true,
      createUnavailableError: (message) => new Error(message),
      describeTimeout: (ms) => `the team store worker timed out after ${ms}ms`,
      describeExit: (code) => `the team store worker exited with code ${code}`,
      describeCrashLoop: (lastError) => `the team store worker crashed repeatedly: ${lastError}`,
      onUnavailable: (error) => console.warn('[team] team store worker unavailable:', error)
    })
  }

  async call(path: string, op: string, args: unknown[]): Promise<unknown> {
    const response = await this.queue.dispatch((id) => ({ id, path, op, args }), this.timeoutMs)
    if (response.ok) {
      return response.value
    }
    if (response.code) {
      throw new TeamStoreError(response.code, response.error)
    }
    throw new Error(response.error)
  }

  /** The store in `path`, every call answered by the worker. */
  store(path: string): TeamStoreRemote {
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: each op forwards its own arguments and the worker answers with that op's return value.
    return Object.fromEntries(
      TEAM_STORE_OPS.map((op) => [op, (...args: unknown[]) => this.call(path, op, args)])
    ) as TeamStoreRemote
  }
}
