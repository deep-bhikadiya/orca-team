import { afterEach, expect, it, vi } from 'vitest'
import type { AgentJournalMessageItem } from '../../../shared/agent-session/journal/agent-session-journal-types'
import { messageWords } from '../../../shared/agent-session/lifecycle/stopping/agent-session-stopped-history'
import {
  HOST_TEST_SESSION as CHAT,
  hostTestMessage,
  hostTestOperationId
} from '../../native-chat/agent-session-wire/host/testing/structured-agent-session-host-test-data.test-fixture'
import { eventually } from '../../native-chat/agent-session-wire/host/testing/structured-agent-session-queued-message-rig-provider.test-fixture'
import {
  createQueuedMessageTestRig,
  QUEUED_RIG_CALLER,
  type QueuedMessageTestRig
} from '../../native-chat/agent-session-wire/host/testing/structured-agent-session-queued-message-rig.test-fixture'
import { TeamDirectory, setActiveTeamDirectory } from '../authz/team-directory'
import type { TeamUser } from '../store/team-store-types'

vi.mock(
  '../../../shared/agent-session/lifecycle/provider-switch/agent-session-provider-switch-release',
  () => ({ isAgentSessionProviderSwitchReleased: () => true })
)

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

let rig: QueuedMessageTestRig | undefined
afterEach(async () => {
  await rig?.dispose()
  setActiveTeamDirectory(null)
})

it('names every writer when "Send all" goes to two agents, and in what the second is told', async () => {
  const directory = new TeamDirectory()
  directory.replace([user('owner', 'owner'), user('ana', 'admin'), user('ben', 'member')], [], [])
  setActiveTeamDirectory(directory)
  rig = await createQueuedMessageTestRig({
    agent: 'claude',
    restartable: true,
    hostDeps: {
      isProviderSwitchReleased: () => true,
      resolveSwitchAccountHome: async (agent) =>
        agent === 'codex'
          ? { variable: 'CODEX_HOME', path: '/private-fixture/codex' }
          : { variable: 'CLAUDE_CONFIG_DIR', path: '/private-fixture/claude' }
    }
  })
  const current = rig
  await current.workingSend()
  const queue = async (id: string, text: string, agent: 'claude' | 'codex', model: string) => {
    const body: AgentJournalMessageItem = hostTestMessage(text)
    const targetSelection = { agent, options: { model } }
    const fields = { body, delivery: 'queue-if-active' as const, targetSelection }
    const sent = await current.host.send(QUEUED_RIG_CALLER, {
      envelope: current.envelope(fields, 'agentSession.send', hostTestOperationId()),
      ...fields,
      body: {
        ...body,
        typedBy: { by: 'device', deviceId: `${id}-pc`, account: id, accountId: `team:${id}` }
      },
      userSend: true
    })
    expect(sent).toMatchObject({ ok: true, value: { queued: {} } })
  }
  await queue('ana', 'Claude one', 'claude', 'claude-opus-4-8')
  await queue('ben', 'Claude two', 'claude', 'claude-opus-4-8')
  await queue('ana', 'Codex one', 'codex', 'gpt-6.2-sol')
  await queue('ben', 'Codex two', 'codex', 'gpt-6.2-sol')
  await current.stop()
  const tail = await current.host.history({ sessionId: CHAT, direction: 'tail' })
  const cards = (tail.ok && tail.page.queuedMessages) || []
  const batch = {
    revision: cards[0]?.batchRevision ?? '',
    messageIds: cards.map(({ messageId }) => messageId)
  }
  const before = current.dispatch.mock.calls.length
  await current.host.queued.queuedMessagesSendAll(QUEUED_RIG_CALLER, {
    envelope: {
      ...current.envelope({ batch }, 'agentSession.queuedMessagesSendAll', hostTestOperationId()),
      expectedRuntimeFence: current.store.getConversation(CHAT)?.currentFence ?? null
    },
    batch
  })
  await eventually(() => expect(current.dispatch.mock.calls).toHaveLength(before + 1))
  await current.settleAccepted(current.dispatch.mock.calls[before]?.[0].clientMessageId ?? '', 't1')
  await eventually(() => expect(current.dispatch.mock.calls).toHaveLength(before + 2))
  const body = current.dispatch.mock.calls[before + 1]?.[0].body
  const told = body ? messageWords(body) : ''
  expect(told).toMatch(/^\[Orca: this message has parts by different writers/)
  expect(told).toMatch(/written by "ana" \(admin\)\.\]\n\nQueued 1[^\n]*\n\nCodex one/)
  expect(told).toMatch(/written by "ben" \(member\)\.\]\n\nQueued 2[^\n]*\n\nCodex two/)
  // The conversation so far goes along, and others wrote in it.
  expect(told).toMatch(/\[user\] \[Written by an agent or a program[^\]]*\] work on this/)
  expect(told).toMatch(
    /\[user\] \[Messages sent as one[^\]]*\] Queued 1 \(from ana\)\n\nClaude one/
  )
})
