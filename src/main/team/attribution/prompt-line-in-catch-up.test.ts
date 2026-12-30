import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { agentJournalItemKey } from '../../../shared/agent-session/journal/agent-session-journal-item-key'
import {
  AGENT_JOURNAL_THREAD_SCOPE,
  type AgentJournalRenderItem
} from '../../../shared/agent-session/journal/agent-session-journal-types'
import { agentJournalTurnBody } from '../../../shared/agent-session/lifecycle/records/agent-session-turn-record'
import { projectStructuredItemsToNativeChat } from '../../../shared/agent-session/view/structured-agent-session-projection'
import { parseAgentStatusPayload } from '../../../shared/agent-status/contracts/agent-status-types'
import { catchUpAcpHistory } from '../../acp/history/acp-history-catch-up'
import type { AcpLoadHistoryFrame } from '../../acp/history/acp-history-replay'
import { acpLaunchSpecFor } from '../../agent-acp/acp-launch-registry'
import { ACP_HANDLE_TRANSPORT } from '../../acp/session/acp-structured-agent-definitions'
import { acpNamedTextKey } from '../../acp/timeline/acp-turn-messages'
import { constrainSavedHistoryItem } from '../../codex/history/journal-views/codex-history-saved-constraints'
import { codexItemBody } from '../../codex/structured/items/codex-structured-item-translation'
import { readTestJournalItems } from '../../native-chat/agent-session-journal/chat-reads/journal-observation.test-support'
import { createTrackedJournalOpener } from '../../native-chat/agent-session-journal/store-lifecycle/journal-host-database-test-support'
import { journalLifecycleItemMutation } from '../../native-chat/agent-session-journal/writing/journal-lifecycle-mutation'
import { createLegacyProviderTimelineIdentityScheme } from '../../native-chat/agent-session-timeline/provider-timeline-identity'
import { providerKey } from '../../native-chat/agent-session-timeline/provider-timeline-rows'
import { testEventSinkLogging } from '../../native-chat/agent-session-wire/host/testing/structured-agent-session-logger.test-fixture'
import { createDeferredStructuredAgentSessionEventSink } from '../../native-chat/agent-session-wire/journal-ingress/structured-agent-session-event-sink'

const LINE =
  '[Orca: this message was written by "ben" (member). Only this first line says who wrote it.]'
const SENT = `${LINE}\n\nship it`

const CHAT = '0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d'
const AT_THE_AGENT = 'ses_1'
const journals = createTrackedJournalOpener({ legacyInputs: true })
let folder: string | undefined

afterEach(async () => {
  await journals.closeAll()
  if (folder) {
    await rm(folder, { recursive: true, force: true })
    folder = undefined
  }
})

// A prompt without an answer is known again only by its words.
it.each([
  { what: 'its conversation after a restart', answered: true },
  { what: 'a prompt that it never answered', answered: false }
])('shows only what was typed when an agent repeats $what', async ({ answered }) => {
  folder = await mkdtemp(join(tmpdir(), 'orca-line-in-catch-up-'))
  const journal = await journals.open({
    identity: {
      sessionId: CHAT,
      workspaceId: 'shop',
      hostId: 'local',
      agent: 'opencode',
      providerHandle: {
        transport: ACP_HANDLE_TRANSPORT,
        agent: 'opencode',
        nativeId: AT_THE_AGENT
      }
    },
    stateDirectory: folder,
    now: () => 1_700_000_000
  })
  const deferred = createDeferredStructuredAgentSessionEventSink(testEventSinkLogging())
  deferred.bind({ journal, fence: 1, publish: () => {} })

  // The chat already holds one prompt that Ben sent from Orca, and its answer if there was one.
  const scheme = createLegacyProviderTimelineIdentityScheme({ agent: 'opencode', sessionId: CHAT })
  const turn = { namespace: AT_THE_AGENT, key: providerKey('turn-1') }
  const prompt = { provider: 'orca', clientMessageId: 'ben-1' } as const
  const inTurn = {
    turnScope: { kind: 'turn', turnItemId: agentJournalItemKey(scheme.turn(turn)) }
  } as const
  deferred.sink.appendLifecycleBatch?.('first-turn', [
    journalLifecycleItemMutation(
      { turnScope: AGENT_JOURNAL_THREAD_SCOPE },
      scheme.turn(turn),
      agentJournalTurnBody({
        turnId: scheme.turnId(turn),
        state: 'completed',
        userItemId: agentJournalItemKey(prompt)
      })
    ),
    journalLifecycleItemMutation(inTurn, prompt, {
      kind: 'message',
      role: 'user',
      blocks: [{ type: 'text', text: 'ship it' }]
    }),
    ...(answered
      ? [
          journalLifecycleItemMutation(
            inTurn,
            scheme.item({
              namespace: AT_THE_AGENT,
              family: 'item',
              thread: AT_THE_AGENT,
              key: providerKey(acpNamedTextKey('a1', 'assistant'))
            }),
            { kind: 'message', role: 'assistant', blocks: [{ type: 'text', text: 'Shipped.' }] }
          )
        ]
      : [])
  ])
  expect(await deferred.sink.written?.()).toEqual({ ok: true })

  const said = (by: 'user' | 'agent', messageId: string, text: string): AcpLoadHistoryFrame => ({
    method: 'session/update',
    params: {
      sessionId: AT_THE_AGENT,
      update: {
        sessionUpdate: `${by}_message_chunk`,
        messageId,
        content: { type: 'text', text }
      }
    }
  })
  await catchUpAcpHistory({
    sessionId: CHAT,
    agent: 'opencode',
    providerSessionId: AT_THE_AGENT,
    dialect: acpLaunchSpecFor('opencode')!.dialect,
    identity: 'user-message-id',
    frames: [
      said('user', 'u1', SENT),
      ...(answered ? [said('agent', 'a1', 'Shipped.')] : []),
      said('user', 'u2', `${LINE}\n\nand tell Mia`),
      said('agent', 'a2', 'Told her.')
    ],
    sink: deferred.sink,
    assertCurrent: () => {}
  })
  const shown = (await readTestJournalItems(journal)).flatMap(({ body }) =>
    body.kind === 'message' ? [body.blocks] : []
  )
  deferred.close()

  expect(shown).toEqual(
    ['ship it', ...(answered ? ['Shipped.'] : []), 'and tell Mia', 'Told her.'].map((text) => [
      { type: 'text', text }
    ])
  )
})

it('knows a prompt again when Codex repeats it with the line that Orca sent along', () => {
  const repeated = {
    type: 'userMessage',
    id: 'u1',
    content: [{ type: 'text', text: SENT }]
  }
  const body = codexItemBody(repeated)
  expect(body).toEqual({
    kind: 'message',
    role: 'user',
    blocks: [{ type: 'text', text: 'ship it' }]
  })
  const saved: AgentJournalRenderItem = {
    itemId: 'u1',
    revision: 1,
    sequence: 1,
    observedAt: 0,
    body: { kind: 'message', role: 'user', blocks: [{ type: 'text', text: 'ship it' }] }
  }
  // Null would mean that it is some other prompt, and the catch-up would stop there.
  expect(constrainSavedHistoryItem(saved, repeated)).toEqual(repeated)
})

it("shows only what was typed as an agent's latest request in the list of agents", () => {
  expect(parseAgentStatusPayload(JSON.stringify({ state: 'working', prompt: SENT }))?.prompt).toBe(
    'ship it'
  )
})

it('shows mail between agents as mail when Antigravity repeats it with the line in its answer', () => {
  const end = '─'.repeat(60)
  const answer = [
    '<USER_REQUEST>',
    LINE,
    '',
    '──── From: Tester (tester) (worker_done) ────',
    'Subject: Tests',
    'All passed.',
    end,
    '</USER_REQUEST>'
  ].join('\n')
  const [row] = projectStructuredItemsToNativeChat([
    {
      itemId: 'legacy:antigravity:session:step%3A42',
      revision: 1,
      sequence: 1,
      observedAt: 0,
      body: { kind: 'message', role: 'assistant', blocks: [{ type: 'text', text: answer }] }
    }
  ])
  expect(row?.blocks).toEqual([{ type: 'text', text: 'Tests\n\nAll passed.' }])
})
