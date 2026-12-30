// A worker can run on another server that this one is paired with. Its server answers calls about it, so they
// never reach the method's own code. Mia and Ben each have such a worker here, through Orca's own dispatcher.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { setStructuredAgentSessionHost } from '../../native-chat/agent-session-wire/host/structured-agent-session-registry'
import type { StructuredAgentSessionHost } from '../../native-chat/agent-session-wire/host/structured-agent-session-host'
import {
  recordRemoteStart,
  reserveRemotePlacement
} from '../../runtime/orchestration/db/remote-owned/remote-placements'
import { openRemoteRunLink } from '../../runtime/orchestration/db/remote-owned/remote-run-links'
import type { OrchestrationWorkerServer } from '../../runtime/orchestration/federation/environment-transport'
import {
  createSessionCallerHarness,
  orchestrationRequest,
  SESSION_X as MIAS_CHAT,
  SESSION_Y as BENS_CHAT,
  sessionRecord,
  type SessionCallerHarness
} from '../../runtime/rpc/orchestration/callers/session.test-fixture'
import { callFrom, signInTeam, type Person } from '../attribution/signed-in-team.test-support'
import { setActiveTeamDirectory } from './team-directory'

const STUDIO: OrchestrationWorkerServer = {
  environmentId: 'env_studio',
  name: 'studio',
  peerFingerprint: 'fp_studio',
  homePeerFingerprint: 'fp_home',
  pairingRevision: 1
}
const OTHERS = "This belongs to another person's session. Ask a team admin for access."

let harness: SessionCallerHarness
let runs: Record<'mia' | 'ben', string>
/** The calls that went on to the other server. */
let forwarded: string[]

/** A run the person's chat leads, and its worker on the other server. */
function placeWorker(person: 'mia' | 'ben', chat: typeof MIAS_CHAT): string {
  const { db } = harness
  const runId = db.runs.createRun({
    objective: 'Fix the login',
    coordinatorHandle: null,
    coordinatorPaneKey: null,
    coordinatorOrcaSessionId: chat
  }).id
  const link = openRemoteRunLink(db, runId, STUDIO)
  const taskId = `task_${person}000000000`
  reserveRemotePlacement(db, {
    link,
    taskId,
    requestKey: person,
    create: { spec: 'Read the log' },
    creator: { kind: 'session', orcaSessionId: chat }
  })
  recordRemoteStart(db, {
    conversationId: link.conversation_id,
    taskId,
    dispatchId: `ctx_${person}000000000`,
    requestKey: person,
    peerRunId: `run_${person}_there`
  })
  return runId
}

beforeEach(() => {
  const host: { current: unknown } = { current: null }
  harness = createSessionCallerHarness(host)
  harness.records.set(
    BENS_CHAT,
    sessionRecord(BENS_CHAT, { location: { workspaceId: 'repo_2::/work/tree-y' } })
  )
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the harness's host holds the records of both chats.
  const chats = host.current as StructuredAgentSessionHost
  setStructuredAgentSessionHost(chats)
  forwarded = []
  const { host: server, orchestration } = harness.runtime.parts
  vi.spyOn(server, 'openAgentSessionRecordStore').mockResolvedValue(chats.deps.store)
  vi.spyOn(orchestration, 'resolveOrchestrationWorkerServer').mockResolvedValue(STUDIO)
  vi.spyOn(orchestration, 'callOrchestrationWorkerServer').mockImplementation(
    async (_server, method) => {
      forwarded.push(method)
      return { workers: [], text: 'All tests pass' }
    }
  )
  signInTeam({ projects: { mia: ['repo_1'], ben: ['repo_2'] } })
  runs = { mia: placeWorker('mia', MIAS_CHAT), ben: placeWorker('ben', BENS_CHAT) }
})
afterEach(() => {
  setActiveTeamDirectory(null)
  setStructuredAgentSessionHost(null)
  harness.close()
  vi.restoreAllMocks()
})

/** 'answered', or the words the person is refused with. */
async function call(person: Person, name: string, params: object): Promise<string> {
  const answer = await harness.dispatcher.dispatch(
    orchestrationRequest(`orchestration.${name}`, { ...params }),
    callFrom(person)
  )
  return answer.ok ? 'answered' : answer.error.message
}
const workerOf = (person: 'mia' | 'ben') => ({ dispatch: `ctx_${person}000000000` })

it("a member can't follow, stop or write to a colleague's worker on another server", async () => {
  const before = harness.db.db.prepare('SELECT * FROM remote_dispatches').all()
  for (const name of ['workerShow', 'workerRead', 'workerStop', 'workerAbandon']) {
    expect(await call('mia', name, workerOf('ben')), name).toBe(OTHERS)
  }
  expect(
    await call('mia', 'send', { to: 'dispatch:ctx_ben000000000', subject: 'Stop', body: 'Stop' })
  ).toBe(OTHERS)
  expect(await call('mia', 'workerList', { run: runs.ben, on: 'studio' })).toBe(OTHERS)
  expect(forwarded).toEqual([])
  expect(harness.db.db.prepare('SELECT * FROM remote_dispatches').all()).toEqual(before)
})

it("follows their own worker there, as an admin follows everyone's", async () => {
  for (const [person, worker] of [
    ['mia', 'mia'],
    ['sam', 'ben']
  ] as const) {
    expect(await call(person, 'workerShow', workerOf(worker)), person).toBe('answered')
    expect(await call(person, 'workerRead', workerOf(worker)), person).toBe('answered')
    expect(await call(person, 'workerList', { run: runs[worker], on: 'studio' })).toBe('answered')
  }
  expect(forwarded).toEqual([
    'orchestration.workerRead',
    'orchestration.workerList',
    'orchestration.workerRead',
    'orchestration.workerList'
  ])
})

it('leaves the other server as a whole to the owner and admins', async () => {
  expect(await call('mia', 'workerList', { on: 'studio' })).toBe(
    'Name one of your own runs or sessions.'
  )
  const work = { spec: 'Read the log', from: MIAS_CHAT, on: 'studio' }
  expect(await call('mia', 'workerStart', work)).toBe(
    'Only the owner and admins can use another server from here.'
  )
  expect(forwarded).toEqual([])
  expect(await call('olivia', 'workerList', { on: 'studio' })).toBe('answered')
})
