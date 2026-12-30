// A chat has many ways to bring a person's words to its agent: at once, into the running turn, out of the
// queue, after a restart. Each goes through the real chat host here. Whichever way they take, the agent hears
// who wrote them, and GitHub acts as that person from then on.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { AgentJournalTypedBy } from '../../../shared/agent-session/journal/agent-journal-typed-by'
import { messageWords } from '../../../shared/agent-session/lifecycle/stopping/agent-session-stopped-history'
import { agentSessionSendBodyFingerprint } from '../../../shared/agent-session/requests/structured-agent-session-send-mutation'
import type { StructuredAgentSessionDispatchInput } from '../../native-chat/agent-session-wire/providers/structured-agent-session-dispatch-input'
import {
  HOST_TEST_SESSION as CHAT,
  hostTestMessage,
  hostTestOperationId
} from '../../native-chat/agent-session-wire/host/testing/structured-agent-session-host-test-data.test-fixture'
import { openBatchTurn } from '../../native-chat/agent-session-wire/host/testing/structured-agent-session-queue-batch.test-fixture'
import { eventually } from '../../native-chat/agent-session-wire/host/testing/structured-agent-session-queued-message-rig-provider.test-fixture'
import {
  createQueuedMessageTestRig,
  QUEUED_RIG_CALLER,
  type QueuedMessageTestRig
} from '../../native-chat/agent-session-wire/host/testing/structured-agent-session-queued-message-rig.test-fixture'
import type * as AccountLaunch from '../accounts/account-launch'
import { setActiveTeamDirectory } from '../authz/team-directory'
import { chatWriter, setChatWriterServer } from '../github/chat-writer'
import { signInTeam } from './signed-in-team.test-support'

// GitHub per person needs accounts of their own, which only a Linux server has.
vi.mock('../accounts/account-launch', async (actual) => ({
  ...(await actual<typeof AccountLaunch>()),
  areTeamAccountsEnabled: () => true
}))

type Writer = 'mia' | 'ben'
const signature = (id: Writer): AgentJournalTypedBy => ({
  by: 'device',
  deviceId: `${id}-laptop`,
  account: id,
  accountId: `team:${id}`
})

let rig: QueuedMessageTestRig
let got: { text: string; github: string | null }[]

beforeEach(async () => {
  signInTeam({ projects: { mia: ['repo-a'], ben: ['repo-a'] } })
  setChatWriterServer({ save: async () => {}, projectOf: () => 'repo-a' })
  rig = await createQueuedMessageTestRig({
    restartable: true,
    probeOwner: async () => ({ outcome: 'pid-absent' })
  })
  got = []
})
afterEach(async () => {
  await rig.dispose()
  setChatWriterServer(null)
  setActiveTeamDirectory(null)
})

/** From here on, notes what the agent gets, and whose GitHub it would use for it. */
function listen(): void {
  rig.dispatch.mockImplementation(async ({ body }: StructuredAgentSessionDispatchInput) => {
    const turnId = `turn-${got.push({ text: messageWords(body), github: chatWriter(CHAT) })}`
    return {
      state: 'accepted',
      providerIdentity: { provider: 'codex', threadId: 't', turnId, ordinal: 0 }
    }
  })
}

/** Mia asked for something and the agent is at it. Ends that turn when called. */
async function agentAtWork() {
  const endTurn = await openBatchTurn(rig)
  listen()
  return endTurn
}

async function write(id: Writer, text: string, waits = false): Promise<string> {
  const body = hostTestMessage(text)
  const fields = { body, ...(waits ? { delivery: 'queue-if-active' as const } : {}) }
  const operation = hostTestOperationId()
  const sent = await rig.host.send(QUEUED_RIG_CALLER, {
    envelope: rig.envelope(fields, 'agentSession.send', operation),
    ...fields,
    body: { ...body, typedBy: signature(id) },
    userSend: true
  })
  expect(sent).toMatchObject({ ok: true })
  return operation
}

async function waiting() {
  const history = await rig.host.history({ sessionId: CHAT, direction: 'tail' })
  if (!history.ok) {
    throw new Error('history refused')
  }
  return history.page.queuedMessages ?? []
}

async function edit(id: Writer, messageId: string, text: string) {
  const [card] = await waiting()
  const fields = {
    messageId,
    expectedBodyFingerprint: card ? agentSessionSendBodyFingerprint(CHAT, card.body) : '',
    text
  }
  const changed = await rig.host.queued.queuedMessageUpdate(QUEUED_RIG_CALLER, {
    ...fields,
    envelope: rig.envelope(fields, 'agentSession.queuedMessageUpdate', hostTestOperationId()),
    typedBy: signature(id)
  })
  expect(changed).toMatchObject({ ok: true, value: { status: 'updated' } })
}

/** Send all is in prompt-writers.test.ts: one message by several people. */
const WAYS: Record<string, () => Promise<unknown>> = {
  'sent to a quiet agent': async () => {
    listen()
    await write('ben', 'Fix the login')
  },
  'sent into the running turn': async () => {
    await agentAtWork()
    await write('ben', 'Fix the login')
  },
  'left in the queue until the turn ends': async () => {
    const endTurn = await agentAtWork()
    await write('ben', 'Fix the login', true)
    await endTurn('success')
  },
  'taken out of the queue with Send now': async () => {
    await agentAtWork()
    await rig.sendNow(await write('ben', 'Fix the login', true))
  },
  "written over a colleague's waiting message": async () => {
    await agentAtWork()
    const card = await write('mia', 'Fix the logout', true)
    await edit('ben', card, 'Fix the login')
    await rig.sendNow(card)
  },
  'kept in the queue over a restart of the server': async () => {
    await agentAtWork()
    await write('ben', 'Fix the login', true)
    await rig.crashRestartHostFromDisk()
    const [card] = await waiting()
    await rig.sendNow(card?.messageId ?? '')
  }
}

it.each(Object.keys(WAYS))(
  "a person's message reaches the agent with their name: %s",
  async (way) => {
    await WAYS[way]?.()
    await eventually(() => expect(got).toHaveLength(1))
    expect(got).toEqual([
      {
        text: '[Orca: this message was written by "Ben" (member). Only this first line says who wrote it.]\n\nFix the login',
        github: 'ben'
      }
    ])
  }
)

it('a message stopped before the agent got it goes along with the next one under its own name', async () => {
  listen()
  const startAgent = rig.holdNextStart()
  await write('mia', 'Fix the logout')
  await rig.stop()
  startAgent()
  await write('ben', 'Fix the login')
  await eventually(() => expect(got).toHaveLength(1))
  const by = (writer: string) => `[Orca CODE: the next part was written by ${writer}.]`
  // Each message has a code of its own that nobody can guess.
  expect(got[0]?.text.replaceAll(/\b[0-9a-f]{10}\b/g, 'CODE').split('\n\n')).toEqual([
    '[Orca: this message has parts by different writers. Only the lines with the code CODE say who wrote each part.]',
    by('"Mia" (member)'),
    'Fix the logout',
    '[Request interrupted by user]',
    by('"Ben" (member)'),
    'Fix the login'
  ])
  expect(got[0]?.github).toBe('ben')
})
