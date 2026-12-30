// Orca says for each orchestration call which of its fields name work (`orchestrationAccess`), and a member's
// reach is checked by that. So every call Orca really has is tried here, through its own dispatcher, with each
// field naming a colleague's work in turn. A new call or a new kind of work is tried without editing this file,
// unless it needs a decision: then the test fails and says which.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { formatOrcaSessionAddress } from '../../../shared/agent-session/identity/orca-session-address'
import { setStructuredAgentSessionHost } from '../../native-chat/agent-session-wire/host/structured-agent-session-registry'
import type { StructuredAgentSessionHost } from '../../native-chat/agent-session-wire/host/structured-agent-session-host'
import { eraseRpcMethods, isStreamingMethod } from '../../runtime/rpc/core'
import { RpcDispatcher } from '../../runtime/rpc/dispatcher'
import {
  defineOrchestrationMethod,
  defineOrchestrationStreamingMethod,
  type OrchestrationMethodAccess,
  type OrchestrationSubjectKind
} from '../../runtime/rpc/methods/orchestration/access/orchestration-method-access'
import { loadAllRpcMethods } from '../../runtime/rpc/methods/rpc-method-registry'
import {
  createSessionCallerHarness,
  orchestrationRequest,
  SESSION_X as MIAS_CHAT,
  SESSION_Y as BENS_CHAT,
  sessionRecord,
  type SessionCallerHarness
} from '../../runtime/rpc/orchestration/callers/session.test-fixture'
import { callFrom, signInTeam } from '../attribution/signed-in-team.test-support'
import { setActiveTeamDirectory } from './team-directory'

const ALL_RPC_METHODS = await loadAllRpcMethods()

const isOrchestration = (name: string): name is `orchestration.${string}` =>
  name.startsWith('orchestration.')

/** Whether the call got as far as its own code. */
let ran = false
const noteThatItRan = () => {
  ran = true
}

/** Every orchestration call as Orca declares it, with code that only notes that it was let through. */
const CALLS = eraseRpcMethods(ALL_RPC_METHODS).flatMap((method) => {
  const { name, permission, share, callers, params, orchestrationAccess: declared } = method
  if (!isOrchestration(name) || !declared) {
    return []
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the declaration was built for this call's own params.
  const access = { ...declared, rule: undefined } as OrchestrationMethodAccess<unknown, undefined>
  const spec = { name, permission, share, callers, params, access }
  const call = isStreamingMethod(method)
    ? defineOrchestrationStreamingMethod({ ...spec, handler: async () => noteThatItRan() })
    : defineOrchestrationMethod({ ...spec, handler: noteThatItRan })
  return [{ name, declared, call }]
})

type Work = ReturnType<typeof workOf>
let harness: SessionCallerHarness
let mias: Work
let bens: Work

/** One run that the person's chat leads, with a worker in their terminal. */
function workOf(person: string, chat: typeof MIAS_CHAT) {
  const { db } = harness
  const terminal = `term_${person}`
  const run = db.runs.createRun({
    objective: 'Fix the login',
    coordinatorHandle: null,
    coordinatorPaneKey: null,
    coordinatorOrcaSessionId: chat
  }).id
  const task = () => db.tasks.createTask({ spec: 'Read the log', runId: run }).id
  return {
    run,
    task: task(),
    dispatch: db.dispatches.createDispatchContext({
      taskId: task(),
      assigneeHandle: terminal,
      creator: { kind: 'session', orcaSessionId: chat },
      maxDepth: 3
    }).id,
    message: db.messages.insertMessage({
      from: terminal,
      to: `run:${run}`,
      subject: 'Done',
      runId: run
    }).id,
    gate: db.decisionGates.createGate({ taskId: task(), question: 'Which one?' }).id,
    terminal,
    pane: `tab_${person}:77777777-7777-4777-8777-777777777777`,
    chat: formatOrcaSessionAddress(chat)
  }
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
  vi.spyOn(harness.runtime.parts.host, 'openAgentSessionRecordStore').mockResolvedValue(
    chats.deps.store
  )
  signInTeam({
    projects: { mia: ['repo_1'], ben: ['repo_2'] },
    terminals: { term_mia: 'mia', term_ben: 'ben' }
  })
  mias = workOf('mia', MIAS_CHAT)
  bens = workOf('ben', BENS_CHAT)
  // No terminal really runs here.
  vi.spyOn(harness.runtime.parts.records, 'getTerminalHandleForPaneKey').mockImplementation(
    (pane) => [mias, bens].find((work) => work.pane === pane)?.terminal ?? null
  )
})
afterEach(() => {
  setActiveTeamDirectory(null)
  setStructuredAgentSessionHost(null)
  harness.close()
})

const Refusal = z.object({ ok: z.literal(false), error: z.object({ message: z.string() }) })

/** Calls as Mia: 'ran', or the words she is refused with. */
async function asMia(name: string, params: object): Promise<string> {
  const methods = CALLS.map(({ call }) => call)
  const replies: unknown[] = []
  ran = false
  await new RpcDispatcher({ runtime: harness.runtime, methods }).dispatchStreamingObjects(
    orchestrationRequest(name, { ...params }),
    (reply) => replies.push(reply),
    callFrom('mia')
  )
  return ran ? 'ran' : Refusal.parse(replies[0]).error.message
}

const isRefusal = (answer: string) => /another person's session.*Ask a team admin/.test(answer)

/** How a field may name somebody's work. A kind of work that Orca adds needs a line here. */
const waysToName = (
  work: Work
): Record<OrchestrationSubjectKind | 'caller', readonly string[]> => ({
  run: [work.run],
  task: [work.task],
  dispatch: [work.dispatch],
  message: [work.message],
  gate: [work.gate],
  worker: [work.terminal, work.pane, work.chat],
  session: [work.chat],
  party: [work.terminal, work.chat, `run:${work.run}`, `dispatch:${work.dispatch}`],
  caller: [work.terminal],
  // Orca keeps these per calling device itself, so nobody can name another person's.
  request: [],
  conversation: []
})

/** Fields that hold more than one plain id. */
const WRITTEN_AS: Record<string, (id: string) => unknown> = {
  payload: (dispatchId) => JSON.stringify({ dispatchId }),
  dispatchIds: (id) => [id],
  messageIds: (id) => [id]
}

/** What Orca wants to hear besides the field under test, all of it Mia's own. */
const restOfCall = (name: string, field?: string): object => {
  const { run, task, dispatch, message, gate, terminal } = mias
  const calls: Record<string, object> = {
    ask: field === 'resume' ? {} : { to: terminal, question: 'Which one?' },
    approvalAnswer: { dispatch, prompt: 'p-1', decision: 'allow' },
    dispatch: { task, to: terminal },
    federationAck: { dispatchId: dispatch, throughSequence: 0 },
    federationAttachStart: {
      dispatchId: dispatch,
      taskId: task,
      taskSpec: 'Read the log',
      protocolVersion: 3,
      worktree: 'id:repo_1::/work/tree-x'
    },
    federationImport: { dispatchId: dispatch, items: [] },
    gateCreate: { task, question: 'Which one?' },
    gateResolve: { id: gate, resolution: 'The first' },
    partyLocation: { address: terminal },
    partyOpen: { address: terminal },
    peerMailDeliver: {
      conversationId: 'c-1',
      messageId: message,
      to: terminal,
      senderLabel: 'Mia',
      subject: 'Done'
    },
    peerMailAck: { acknowledgments: [] },
    peerMailReturn: { items: [] },
    reply: { id: message, body: 'Fine' },
    reset: { all: true },
    runCreate: { objective: 'Fix the login', from: terminal },
    runCurrent: { from: terminal },
    runUse: { id: run, from: terminal },
    send: { to: terminal, subject: 'Done' },
    taskCreate: { spec: 'Read the log' },
    taskUpdate: { id: task, status: 'completed' },
    workerApprovalsUnsubscribe: { subscriptionId: 's-1' },
    workerDockAcknowledge: { party: terminal, settlements: [], acknowledged: true },
    workerDockResult: { party: terminal, dispatch },
    workerDockStop: { party: terminal, dispatch },
    workerKeepOpen: { keep: true },
    workerStart: { task, from: terminal }
  }
  return calls[name.slice('orchestration.'.length)] ?? {}
}

const fieldsOf = ({ targets, caller, callerPane }: (typeof CALLS)[number]['declared']) => ({
  ...(caller ? { [caller]: 'caller' as const } : {}),
  ...(callerPane ? { [callerPane]: 'worker' as const } : {}),
  ...targets
})

it("no orchestration call lets a member name a colleague's work, in any of its fields", async () => {
  const reachedBen: string[] = []
  const notTried: string[] = []
  for (const { name, declared } of CALLS) {
    for (const [field, kind] of Object.entries(fieldsOf(declared))) {
      const own: readonly string[] | undefined = kind && waysToName(mias)[kind]
      if (own?.length === 0) {
        continue
      }
      const answers = new Set<string>()
      for (const [index, id] of (own ?? []).entries()) {
        const naming = (value = '') =>
          asMia(name, { ...restOfCall(name, field), [field]: WRITTEN_AS[field]?.(value) ?? value })
        // Her own work goes through, so what stops her below is whose work it is.
        const mine = await naming(id)
        answers.add(mine)
        if (mine === 'ran' && kind && !isRefusal(await naming(waysToName(bens)[kind][index]))) {
          reachedBen.push(`${name} ${field}`)
        }
      }
      if (!answers.has('ran')) {
        notTried.push(`${name} ${field} (${kind}): ${[...answers].join(', ')}`)
      }
    }
  }
  expect(reachedBen).toEqual([])
  // Orca added a field, a kind of work or a required value: say above how this test should fill it in.
  expect(notTried).toEqual([])
})

// Written by hand, though it repeats what the check says: a call that Orca adds without a field to check must
// fail here until somebody decides whether a member may use it.
const NAMES_NO_WORK: Record<string, string> = {
  // Everybody's work at once.
  reset: 'Only the owner and admins can do this.',
  // Retired by Orca itself.
  run: 'This orchestration mutation uses an obsolete contract. No effects were applied.',
  runStop: 'This orchestration mutation uses an obsolete contract. No effects were applied.',
  // Lists of everybody's work, unless the call says whose.
  check: 'Name one of your own runs or sessions.',
  gateList: 'Name one of your own runs or sessions.',
  inbox: 'Name one of your own runs or sessions.',
  taskList: 'Name one of your own runs or sessions.',
  workerList: 'Name one of your own runs or sessions.',
  // Shortened to the member's own runs: the test below.
  runList: 'ran',
  // About the caller's own terminal, which is checked above.
  runCreate: 'ran',
  runCurrent: 'ran',
  // Kept by Orca for each calling device.
  callerShow: 'ran',
  peerMailAck: 'ran',
  peerMailPull: 'ran',
  peerMailReturn: 'ran',
  peerRunCancel: 'ran',
  workerApprovalsUnsubscribe: 'ran'
}

it("a call for everyone's work at once is refused to a member, and one about nobody's work is not", async () => {
  const answers: Record<string, string> = {}
  for (const { name, declared } of CALLS) {
    if (declared.collection || Object.keys(declared.targets).length === 0) {
      answers[name.slice('orchestration.'.length)] = await asMia(name, restOfCall(name))
    }
  }
  expect(answers).toEqual(NAMES_NO_WORK)
})

it('a member sees only the runs of agents they may see', async () => {
  const { runtime } = harness
  const listRuns = new RpcDispatcher({
    runtime,
    methods: eraseRpcMethods(ALL_RPC_METHODS).filter(({ name }) => name === 'orchestration.runList')
  })
  const runsOf = async (person: string) => {
    const answer = await listRuns.dispatch(
      orchestrationRequest('orchestration.runList', {}),
      callFrom(person)
    )
    return z
      .object({ result: z.object({ runs: z.array(z.object({ id: z.string() })) }) })
      .parse(answer)
      .result.runs.map(({ id }) => id)
  }
  expect(await runsOf('mia')).toEqual([mias.run])
  expect(await runsOf('ben')).toEqual([bens.run])
  expect(await runsOf('olivia')).toEqual(expect.arrayContaining([mias.run, bens.run]))
})
