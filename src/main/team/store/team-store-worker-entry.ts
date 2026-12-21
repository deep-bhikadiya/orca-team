// Orca Team: the team store worker. Every team store SQL statement runs here, off the runtime's
// thread, one request at a time.
import { parentPort } from 'node:worker_threads'
import { TeamStore } from './team-store'
import { TeamStoreError } from './team-store-error'
import { callTeamStoreOp, isTeamStoreOp } from './team-store-ops'
import type { TeamStoreWorkerRequest, TeamStoreWorkerResponse } from './team-store-worker-protocol'
import { installWorkerSendLedger } from '../../worker-threads/worker-send-ledger'

installWorkerSendLedger('orca-team-store')

const IDLE_SHRINK_MS = 30_000
let idleShrinkTimer: ReturnType<typeof setTimeout> | undefined
const opened = new Map<string, TeamStore>()

function storeFor(path: string): TeamStore {
  let store = opened.get(path)
  if (!store) {
    store = TeamStore.open(path)
    opened.set(path, store)
  }
  return store
}

/** Exported for tests, which run it in process behind the same request shape. */
export function handleTeamStoreRequest(request: TeamStoreWorkerRequest): TeamStoreWorkerResponse {
  try {
    if (!isTeamStoreOp(request.op)) {
      throw new Error(`The team store worker has no ${request.op}.`)
    }
    const value = callTeamStoreOp(storeFor(request.path), request.op, request.args)
    return { id: request.id, ok: true, value }
  } catch (error) {
    if (error instanceof TeamStoreError) {
      return { id: request.id, ok: false, error: error.message, code: error.code }
    }
    return {
      id: request.id,
      ok: false,
      error: error instanceof Error ? error.message : String(error)
    }
  }
}

/** Closes every open file; the next request reopens. */
export function closeTeamStores(): void {
  if (idleShrinkTimer !== undefined) {
    clearTimeout(idleShrinkTimer)
    idleShrinkTimer = undefined
  }
  for (const store of opened.values()) {
    store.dispose()
  }
  opened.clear()
}

const port = parentPort
if (port) {
  port.on('message', (request: TeamStoreWorkerRequest) => {
    if (idleShrinkTimer !== undefined) {
      clearTimeout(idleShrinkTimer)
    }
    port.postMessage(handleTeamStoreRequest(request))
    idleShrinkTimer = setTimeout(() => {
      idleShrinkTimer = undefined
      for (const store of opened.values()) {
        store.shrinkMemory()
      }
    }, IDLE_SHRINK_MS)
    idleShrinkTimer.unref?.()
  })
  port.on('close', closeTeamStores)
}
