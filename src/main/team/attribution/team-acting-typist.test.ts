import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { AgentJournalMessageItem } from '../../../shared/agent-session/journal/agent-session-journal-types'
import { agentSessionSendBodyFingerprint } from '../../../shared/agent-session/requests/structured-agent-session-send-mutation'
import { combinedQueueBody } from '../../native-chat/agent-session-journal/queued-messages/journal-domain-queue-batch-body'
import { hostTestMessage } from '../../native-chat/agent-session-wire/host/testing/structured-agent-session-host-test-data.test-fixture'
import { sendToAgentConversation } from '../../runtime/agent-conversations/agent-conversation-send'
import { runWithActiveRpcCaller } from '../../runtime/rpc/callers/active-call'
import { prepareStructuredAgentSessionCreateForWorktree } from '../../runtime/rpc/methods/structured-sessions/creation/structured-agent-session-create'
import type * as AccountLaunch from '../accounts/account-launch'
import { TeamDirectory, setActiveTeamDirectory } from '../authz/team-directory'
import type { TeamUser } from '../store/team-store-types'
import { runAsTeamPerson } from './team-attribution'
import { withActingTypist } from './team-typist'

const accounts = vi.hoisted(() => ({ on: true }))
vi.mock('../accounts/account-launch', async (actual) => ({
  ...(await actual<typeof AccountLaunch>()),
  areTeamAccountsEnabled: () => accounts.on
}))
const send = vi.hoisted(() =>
  vi.fn(async (_caller: unknown, _message: { body: unknown }) => ({
    ok: true,
    value: { clientMessageId: 'm', queued: {} }
  }))
)
vi.mock(
  '../../runtime/rpc/methods/structured-sessions/creation/structured-agent-session-gate',
  () => ({ requireInstalledStructuredHost: async () => ({ send }) })
)

const CHAT = '0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d'
const message = hostTestMessage('hello')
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
const mia = { by: 'device', deviceId: 'team:mia', account: 'mia', accountId: 'team:mia' }
// Another program can say it runs in Mia's terminal, so it is not signed as her own typing.
const miasProgram = { ...mia, deviceId: 'team-program:mia' }

beforeEach(() => {
  accounts.on = true
  const directory = new TeamDirectory()
  directory.replace([user('owner', 'owner'), user('mia', 'member')], [], [], {
    owners: ['term-1', CHAT].map((handle) => ({ handle, userId: 'mia' }))
  })
  setActiveTeamDirectory(directory)
})
afterEach(() => {
  send.mockClear()
  setActiveTeamDirectory(null)
})

/** Runs as an `orca` command does inside a terminal, or inside a chat's agent. */
function fromCommand<T>(run: () => T, inChat = false): T {
  const caller = { kind: 'local-cli' } as const
  return inChat
    ? runWithActiveRpcCaller(caller, run, CHAT)
    : runWithActiveRpcCaller(caller, run, undefined, undefined, false, 'term-1')
}

it('signs what Orca writes for a person, but not what an agent in a chat sends', () => {
  const typedBy = (body: AgentJournalMessageItem) => withActingTypist(body).typedBy
  // Naming a terminal proves nothing, and whose message it is decides whose GitHub a chat uses.
  expect(fromCommand(() => typedBy(message))).toBeUndefined()
  // One that doesn't say where it runs is nobody's either, least of all the owner's.
  const unknown = { kind: 'local-cli' } as const
  expect(runWithActiveRpcCaller(unknown, () => typedBy(message))).toBeUndefined()
  // The chat was started by Mia, but others write in it too.
  expect(fromCommand(() => typedBy(message), true)).toBeUndefined()
  // An automation stays its person's, whoever started this run.
  expect(fromCommand(() => runAsTeamPerson('mia', () => typedBy(message)), true)).toEqual(mia)
  expect(fromCommand(() => typedBy({ ...message, typedBy: { by: 'host' } }))).toEqual({
    by: 'host'
  })
  expect(fromCommand(() => typedBy({ ...message, origin: 'connector' }))).toBeUndefined()
  // The agent is told who wrote it either way, but never the owner's name for work nobody asked for.
  accounts.on = false
  expect(fromCommand(() => typedBy(message))).toEqual(miasProgram)
  expect(runWithActiveRpcCaller(unknown, () => typedBy(message))).toBeUndefined()
  expect(typedBy(message)).toBeUndefined()
})

it('signs `orca agent send`', async () => {
  accounts.on = false
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: a resumed send reads only these.
  const ctx = {
    orchestrationMutation: { requestId: 'r', callerFingerprint: 'f' },
    checkpointMutationReceipt: () => {},
    recordMutationReceipt: () => {},
    pendingMutationCheckpoint: {
      v: 1,
      kind: 'chat',
      orcaSessionId: CHAT,
      chat: {
        sessionId: CHAT,
        operationId: 'op',
        fingerprint: agentSessionSendBodyFingerprint(CHAT, message),
        epoch: 'e',
        fence: 1
      }
    }
  } as unknown as Parameters<typeof sendToAgentConversation>[0]
  await fromCommand(() => sendToAgentConversation(ctx, { id: CHAT, text: 'hello' }))
  expect(send.mock.lastCall?.[1].body).toEqual({ ...message, typedBy: miasProgram })
})

it("signs a new chat's first message", async () => {
  accounts.on = false
  const envelope = {
    sessionId: CHAT,
    clientOperationId: 'op',
    expectedRuntimeFence: null,
    payloadFingerprint: 'f'
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: an at-rest create reads only these.
  const args = {
    runtime: {
      parts: {
        chatHost: {
          resolveStructuredAgentSessionCreateIntent: async () => ({ location: {}, envelope })
        }
      }
    },
    ensureHost: async () => ({ deps: { store: { getOperationRow: () => null } } }),
    envelope,
    agent: 'claude',
    caller: { callerKey: 'c' },
    atRest: true,
    firstMessage: { clientMessageId: 'm1', body: message }
  } as unknown as Parameters<typeof prepareStructuredAgentSessionCreateForWorktree>[0]
  const { atRest } = await fromCommand(() => prepareStructuredAgentSessionCreateForWorktree(args))
  expect(atRest?.firstMessage).toEqual({
    clientMessageId: 'm1',
    body: { ...message, typedBy: miasProgram }
  })
})

it('gives cards sent together to whoever wrote the last one', () => {
  const ana = { by: 'device', deviceId: 'd', account: 'ana', accountId: 'team:ana' } as const
  const cards = [{ body: { ...message, typedBy: ana } }, { body: message }]
  expect(combinedQueueBody(cards).typedBy).toBeUndefined()
  expect(combinedQueueBody(cards.toReversed()).typedBy).toEqual(ana)
  accounts.on = false
  expect(combinedQueueBody(cards).typedBy).toMatchObject({ by: 'device', deviceId: 'd' })
})
