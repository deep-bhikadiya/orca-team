import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import {
  HOST_TEST_SESSION as CHAT,
  hostTestMessage,
  hostTestOperationId
} from '../../native-chat/agent-session-wire/host/testing/structured-agent-session-host-test-data.test-fixture'
import { StructuredAgentSessionInputNotAdmitted } from '../../native-chat/agent-session-wire/delivery/structured-agent-session-input-admission'
import { openBatchTurn } from '../../native-chat/agent-session-wire/host/testing/structured-agent-session-queue-batch.test-fixture'
import { eventually } from '../../native-chat/agent-session-wire/host/testing/structured-agent-session-queued-message-rig-provider.test-fixture'
import {
  createQueuedMessageTestRig,
  QUEUED_RIG_CALLER,
  type QueuedMessageTestRig
} from '../../native-chat/agent-session-wire/host/testing/structured-agent-session-queued-message-rig.test-fixture'
import { performThreadGoalChange } from '../../native-chat/agent-session-wire/operations/structured-agent-session-thread-goal'
import { performPrompt } from '../../native-chat/agent-session-wire/operations/structured-agent-session-turns-prompt'
import { AgentSessionPromptUnavailableError } from '../../native-chat/agent-session-wire/providers/structured-agent-session-adapter-errors'
import { runWithActiveRpcCaller } from '../../runtime/rpc/callers/active-call'
import { NATIVE_CHAT_USAGE_LIMIT_CONTINUE_MESSAGE } from '../../../shared/native-chat/transcript/continuation/native-chat-usage-limit-cut'
import { agentJournalItemKey } from '../../../shared/agent-session/journal/agent-session-journal-item-key'
import type { AgentJournalTypedBy } from '../../../shared/agent-session/journal/agent-journal-typed-by'
import type * as AccountLaunch from '../accounts/account-launch'
import { TeamDirectory, setActiveTeamDirectory } from '../authz/team-directory'
import type { TeamChatWriter } from '../store/team-store-chat-writers'
import type { TeamUser } from '../store/team-store-types'
import {
  chatWriter,
  dispatchAsWriter,
  noteAnswerWords,
  noteChatWriter,
  restoreChatWriters,
  setChatWriterServer
} from './chat-writer'

const accounts = vi.hoisted(() => ({ on: true }))
vi.mock('../accounts/account-launch', async (actual) => ({
  ...(await actual<typeof AccountLaunch>()),
  areTeamAccountsEnabled: () => accounts.on
}))

const user = (id: string, role: TeamUser['role']): TeamUser => ({
  id,
  email: `${id}@example.com`,
  displayName: id,
  gitName: null,
  gitEmail: null,
  role,
  status: 'active',
  hasPassword: true,
  createdAt: 0,
  updatedAt: 0,
  lastSignInAt: null
})
const device = (id: string): AgentJournalTypedBy => ({
  by: 'device',
  deviceId: `${id}-laptop`,
  account: id,
  accountId: `team:${id}`
})
const signed = (typedBy?: AgentJournalTypedBy, text = 'push it') => ({
  ...hostTestMessage(text),
  ...(typedBy ? { typedBy } : {})
})

let directory: TeamDirectory
let rig: QueuedMessageTestRig | undefined
const save = vi.fn(async (_writer: TeamChatWriter) => {})

function load(members: readonly string[]): void {
  directory.replace(
    [user('owner', 'owner'), user('ana', 'member'), user('ben', 'member')],
    ['ana', 'ben'].map((id) => ({
      deviceId: `${id}-laptop`,
      userId: id,
      label: null,
      linkedAt: 0,
      linkedBy: null,
      revokedAt: null
    })),
    members.map((userId) => ({ userId, projectId: 'repo-a' })),
    { owners: [{ handle: CHAT, userId: 'ana' }] }
  )
}

beforeEach(() => {
  accounts.on = true
  directory = new TeamDirectory()
  load(['ana', 'ben'])
  setActiveTeamDirectory(directory)
  setChatWriterServer({ save, projectOf: () => 'repo-a' })
})

afterEach(async () => {
  await rig?.dispose()
  rig = undefined
  save.mockReset()
  setChatWriterServer(null)
  setActiveTeamDirectory(null)
})

it('is whoever the last message is stamped with, and nobody for one without a person', async () => {
  // Before the first message, whoever started the chat.
  expect(chatWriter(CHAT)).toBe('ana')
  const after = async (message: Parameters<typeof noteChatWriter>[1]) => {
    await noteChatWriter(CHAT, message)
    return chatWriter(CHAT)
  }
  expect(await after(signed(device('ben')))).toBe('ben')
  // Orca telling the agent to go on keeps the writer.
  expect(await after({ ...signed(), origin: 'restart-continuation' })).toBe('ben')
  expect(await after(signed(undefined, NATIVE_CHAT_USAGE_LIMIT_CONTINUE_MESSAGE))).toBe('ben')
  expect(await after(signed({ by: 'host' }))).toBe('owner')
  expect(await after(signed({ by: 'agent' }))).toBeNull()
  expect(await after(signed(device('ana')))).toBe('ana')
  // Agent mail and anything else unsigned.
  expect(await after(signed())).toBeNull()
  expect(
    await after(signed({ by: 'device', deviceId: 'x', account: 'ana', accountId: 'a9' }))
  ).toBe(null)
  expect(save.mock.lastCall).toEqual([{ sessionId: CHAT, userId: null }])
})

it('knows the writer after a restart, without undoing a newer one', async () => {
  await noteChatWriter('newer', signed(device('ben')))
  restoreChatWriters([
    { sessionId: CHAT, userId: null },
    { sessionId: 'newer', userId: 'ana' }
  ])
  expect(chatWriter(CHAT)).toBeNull()
  expect(chatWriter('newer')).toBe('ben')
})

it('hands the agent nothing whose writer could not be saved', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  save.mockRejectedValueOnce(new Error('disk full'))
  await expect(noteChatWriter(CHAT, signed(device('ben')))).rejects.toMatchObject({
    outcome: { state: 'rejected', rejection: { kind: 'hostFault', neverReachedAgent: true } }
  })
  expect(chatWriter(CHAT)).toBe('ana')
})

it('counts words typed with an answer, not a plain choice', async () => {
  const answer = (response: Parameters<typeof noteAnswerWords>[1]) =>
    runWithActiveRpcCaller({ kind: 'paired-device', deviceId: 'ben-laptop' }, () =>
      noteAnswerWords(CHAT, response)
    )
  await answer({ kind: 'option', optionId: 'allow' })
  await answer({ kind: 'answers', answers: [{ questionId: 'q1', optionIds: ['main'] }] })
  expect(chatWriter(CHAT)).toBe('ana')
  await answer({ kind: 'option', optionId: 'deny', feedback: 'push to dev instead' })
  expect(chatWriter(CHAT)).toBe('ben')
  await noteChatWriter(CHAT, signed(device('ana')))
  await answer({ kind: 'answers', answers: [{ questionId: 'q1', optionIds: [], other: 'dev' }] })
  expect(chatWriter(CHAT)).toBe('ben')
})

it('asks who wrote before the agent gets a typed answer or a goal, and forgets it on a refusal', async () => {
  const got: (string | null)[] = []
  const itemId = agentJournalItemKey({ provider: 'claude', sessionId: CHAT, uuid: 'ask' })
  const prompt = {
    kind: 'approval',
    declineFeedback: true,
    options: [{ id: 'no', label: 'No', intent: 'reject_once' }],
    resolution: { state: 'pending' }
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: a decline and a goal read only these up to the agent, which refuses both.
  const ctx = {
    sessionId: CHAT,
    fence: 1,
    agent: 'codex',
    now: () => 1,
    agents: { capabilities: () => ({ threadGoal: true }), definition: () => undefined },
    readWork: async () => ({ current: true, activeTurn: null }),
    adapter: {
      answerPrompt: async () => {
        got.push(chatWriter(CHAT))
        throw new AgentSessionPromptUnavailableError('gone')
      },
      changeThreadGoal: async () => {
        got.push(chatWriter(CHAT))
        return { ok: false, rejected: 'no' }
      }
    },
    journal: {
      reads: {
        item: async () => ({ itemId, revision: 1, body: prompt }),
        threadGoalSource: async () => ({ goal: null })
      },
      appendClaimingAttachments: async () => {},
      withdrawGoalObjective: async () => {},
      keepGoalAttachments: async () => {}
    }
  } as unknown as Parameters<typeof performPrompt>[0]
  await runWithActiveRpcCaller({ kind: 'paired-device', deviceId: 'ben-laptop' }, () =>
    performPrompt(ctx, {
      itemId,
      expectedRevision: 1,
      kind: 'approval',
      optionId: 'no',
      feedback: 'push to dev'
    })
  )
  await runWithActiveRpcCaller({ kind: 'desktop' }, () =>
    performThreadGoalChange(ctx, {
      clientOperationId: 'op',
      change: { kind: 'set', objective: 'ship it' }
    })
  )
  expect(got).toEqual(['ben', 'owner'])
  expect(chatWriter(CHAT)).toBe('ana')
  expect(save.mock.lastCall).toEqual([{ sessionId: CHAT, userId: 'ana' }])
})

it('goes back to the last message the agent got, in whatever order others are refused', async () => {
  const ana = await noteChatWriter(CHAT, signed(device('ana')))
  await ana(true)
  const ben = await noteChatWriter(CHAT, signed(device('ben')))
  const owner = await noteChatWriter(CHAT, signed({ by: 'host' }))
  await ben(false)
  expect(chatWriter(CHAT)).toBe('owner')
  await owner(false)
  expect(chatWriter(CHAT)).toBe('ana')
})

it('keeps the writer when the agent refuses a message, not when it may have got it', async () => {
  const hand = (dispatch: () => Promise<{ state: string }>) =>
    dispatchAsWriter(CHAT, signed(device('ben')), () => {
      expect(chatWriter(CHAT)).toBe('ben')
      return dispatch()
    })
  await hand(async () => ({ state: 'rejected' }))
  expect(chatWriter(CHAT)).toBe('ana')
  // It waits for a new agent, and is handed over again then.
  await expect(
    hand(() => Promise.reject(new StructuredAgentSessionInputNotAdmitted()))
  ).rejects.toThrow('not admitted')
  expect(chatWriter(CHAT)).toBe('ana')
  expect(save.mock.lastCall).toEqual([{ sessionId: CHAT, userId: 'ana' }])
  await hand(async () => ({ state: 'unknown' }))
  expect(chatWriter(CHAT)).toBe('ben')
})

it('changes nothing while people have no accounts of their own', async () => {
  accounts.on = false
  await noteChatWriter(CHAT, signed(device('ben')))
  expect(save).not.toHaveBeenCalled()
  expect(chatWriter(CHAT)).toBe('ana')
})

function write(current: QueuedMessageTestRig, id: string, text: string, queue = false) {
  const body = hostTestMessage(text)
  const fields = { body, ...(queue ? { delivery: 'queue-if-active' as const } : {}) }
  const operation = hostTestOperationId()
  const sent = current.host.send(QUEUED_RIG_CALLER, {
    envelope: current.envelope(fields, 'agentSession.send', operation),
    ...fields,
    body: { ...body, typedBy: device(id) },
    userSend: true
  })
  return sent.then(() => operation)
}

it('counts a message as the agent gets it, and hands over none whose writer lost the project', async () => {
  rig = await createQueuedMessageTestRig()
  const current = rig
  const finishTurn = await openBatchTurn(current)
  const seen: (string | null)[] = []
  current.dispatch.mockImplementation(async () => {
    seen.push(chatWriter(CHAT))
    const turnId = `turn-${seen.length}`
    const providerIdentity = { provider: 'codex', threadId: 't', turnId, ordinal: 0 } as const
    return { state: 'accepted', providerIdentity }
  })
  await write(current, 'ben', 'queued', true)
  // Goes into the running turn, ahead of what is queued.
  await write(current, 'ana', 'steered')
  await eventually(() => expect(seen).toEqual(['ana']))
  await finishTurn('success')
  await eventually(() => expect(seen).toEqual(['ana', 'ben']))

  load(['ana'])
  const refused = await write(current, 'ben', 'too late')
  await eventually(async () =>
    expect(await current.submission(refused)).toMatchObject({
      dispatchState: 'rejected',
      reason: expect.stringContaining('the person who wrote it can no longer use this project')
    })
  )
  expect(seen).toHaveLength(2)
})

it("gives a bot nothing once its person can't use the server any more, nor an admin's GitHub before", async () => {
  const bots = new TeamDirectory(undefined, () => 'folder:scout')
  const ana = (status: TeamUser['status']) =>
    bots.replace([user('owner', 'owner'), { ...user('ana', 'member'), status }], [], [], {}, {}, [
      { projectId: 'folder:scout', userId: 'ana' }
    ])
  ana('active')
  setActiveTeamDirectory(bots)
  await runWithActiveRpcCaller({ kind: 'desktop' }, () =>
    noteAnswerWords(CHAT, { kind: 'option', optionId: 'deny', feedback: 'push it' })
  )
  expect(chatWriter(CHAT)).toBeNull()

  rig = await createQueuedMessageTestRig()
  const current = rig
  const finishTurn = await openBatchTurn(current)
  const queued = current.send('go on with it', 'queue-if-active')
  await queued.result
  current.dispatch.mockClear()
  ana('suspended')
  await finishTurn('success')
  await eventually(async () =>
    expect(await current.handoff(queued.id)).toMatchObject({
      dispatchState: 'rejected',
      reason: expect.stringContaining('This bot has stopped')
    })
  )
  const sent = current.send('are you there?')
  await sent.result
  await eventually(async () =>
    expect(await current.submission(sent.id)).toMatchObject({ dispatchState: 'rejected' })
  )
  expect(current.dispatch).not.toHaveBeenCalled()
})
