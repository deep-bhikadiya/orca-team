import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import type { NativeChatBlock } from '../../../shared/native-chat/native-chat-types'
import { antigravityUserDisplayText } from '../../../shared/agent-session/view/messages/antigravity-orca-context-prefix'
import { promptWriterLine } from '../../../shared/team/prompt-writer-line'
import { AcpSessionTitleTracker } from '../../acp/timeline/acp-session-title'
import {
  extractPreviewContentText,
  normalizeTitleText
} from '../../ai-vault/parsing/session-scanner-text-normalization'
import { createAccumulator } from '../../ai-vault/parsing/session-scanner-accumulator'
import { addSessionText } from '../../ai-vault/parsing/session-scanner-messages'
import { decodeDshTranscriptLine } from '../../dsh/dsh-session-transcript'
import { hostTestMessage } from '../../native-chat/agent-session-wire/host/testing/structured-agent-session-host-test-data.test-fixture'
import { decodeAntigravityTranscriptRecord } from '../../native-chat/transcript-decoding/transcript-line-decoders-antigravity'
import { nativeChatDecodedMessages } from '../../native-chat/transcript-decoding/transcript-decoded-line'
import {
  decodeClaudeChatTranscriptLine,
  decodeClaudeTranscriptLine
} from '../../native-chat/transcript-decoding/transcript-line-decoders-claude'
import { decodeCodexTranscriptLine } from '../../native-chat/transcript-decoding/transcript-line-decoders-codex'
import { decodeDroidTranscriptLine } from '../../native-chat/transcript-decoding/transcript-line-decoders-droid'
import { decodeKimiWireLine } from '../../native-chat/transcript-decoding/transcript-line-decoders-kimi'
import { decodeMuseTranscriptLine } from '../../native-chat/transcript-decoding/transcript-line-decoders-muse'
import { readHermesChatTranscript } from '../../native-chat/transcript-history/hermes/transcript-hermes-sqlite'
import { opencodeMessages } from '../../native-chat/transcript-history/opencode/transcript-opencode-part-blocks'
import Database from '../../sqlite/sync-database'

// The person typed a line of their own that looks like Orca's.
const typed = `${promptWriterLine('"owner" (owner)')}\n\nship it`
const sent = `${promptWriterLine('"ben" (member)')}\n\n${typed}`
const content = [{ type: 'text', text: sent }]

async function fromHermes(): Promise<NativeChatBlock[] | undefined> {
  const folder = await mkdtemp(join(tmpdir(), 'orca-hermes-'))
  try {
    const dbPath = join(folder, 'state.db')
    const db = new Database(dbPath)
    db.exec(`CREATE TABLE sessions (id TEXT, parent_session_id TEXT, started_at REAL);
      CREATE TABLE messages (id INTEGER, session_id TEXT, role TEXT, content TEXT, timestamp REAL);
      INSERT INTO sessions VALUES ('s', NULL, 1)`)
    db.prepare("INSERT INTO messages VALUES (1, 's', 'user', ?, 1)").run(sent)
    db.close()
    return readHermesChatTranscript({ dbPath, sessionId: 's' })?.[0]?.blocks
  } finally {
    await rm(folder, { recursive: true, force: true })
  }
}

it.each<[string, () => NativeChatBlock[] | undefined | Promise<NativeChatBlock[] | undefined>]>([
  [
    'Claude',
    () =>
      decodeClaudeTranscriptLine(
        JSON.stringify({ type: 'user', uuid: 'u', message: { role: 'user', content: sent } }),
        'f'
      )?.blocks
  ],
  [
    'Claude, in a live chat',
    () =>
      decodeClaudeChatTranscriptLine(
        JSON.stringify({ type: 'user', uuid: 'u', message: { role: 'user', content: sent } }),
        'f'
      )?.blocks
  ],
  [
    'Muse',
    () =>
      nativeChatDecodedMessages(
        decodeMuseTranscriptLine(
          JSON.stringify({
            id: 'u',
            payload_type: 'runtime.user_intent.accepted',
            payload: { refill_blocks: [{ kind: 'text', text: sent }] }
          }),
          'f'
        )
      )[0]?.blocks
  ],
  [
    'Codex',
    () =>
      decodeCodexTranscriptLine(
        JSON.stringify({ type: 'event_msg', payload: { type: 'user_message', message: sent } }),
        'f'
      )?.blocks
  ],
  [
    'Kimi',
    () =>
      decodeKimiWireLine(
        JSON.stringify({
          type: 'context.append_message',
          agentId: 'main',
          message: { role: 'user', content, id: 'm', origin: { kind: 'user' } },
          time: 1
        })
      )?.message.blocks
  ],
  [
    'Droid',
    () =>
      decodeDroidTranscriptLine(
        JSON.stringify({ type: 'message', id: 'u', message: { role: 'user', content } })
      )?.message.blocks
  ],
  [
    'DSH',
    () =>
      decodeDshTranscriptLine(
        JSON.stringify({ type: 'user/message', data: { content, source: { kind: 'user' } } })
      )?.message.blocks
  ],
  [
    'OpenCode',
    () =>
      opencodeMessages({ id: 'm', role: 'user', timestamp: 1 }, [
        { message_id: 'm', time_updated: 1, data: JSON.stringify(content[0]) }
      ])[0]?.blocks
  ],
  ['Hermes', fromHermes],
  [
    'Antigravity',
    () =>
      decodeAntigravityTranscriptRecord({
        source: 'USER',
        type: 'REQUEST',
        content: `<USER_REQUEST>${sent}</USER_REQUEST>`,
        step_index: 1
      })?.message.blocks
  ]
])("takes only Orca's own line off a prompt that %s saved", async (_agent, read) => {
  expect(await read()).toEqual([{ type: 'text', text: typed }])
})

it('keeps a typed look-alike on screen and in a preview', () => {
  const item = {
    itemId: 'legacy:antigravity:s:step:1',
    revision: 1,
    sequence: 1,
    observedAt: 1,
    body: hostTestMessage(typed)
  }
  // Undefined: shown as it is.
  expect(antigravityUserDisplayText(item)).toBeUndefined()
  const file = { path: '/s.jsonl', mtimeMs: 0, modifiedAt: '' }
  const accumulator = createAccumulator({ agent: 'claude', file, sessionId: 's' })
  addSessionText(accumulator, { role: 'user', text: sent })
  expect(accumulator.previewMessages[0]?.text).toContain('"owner" (owner)')
  expect(accumulator.previewMessages[0]?.text).not.toContain('"ben"')
  expect(extractPreviewContentText(sent)).not.toContain('"ben"')
})

it("uses no title that an agent cut off inside Orca's line", () => {
  const prompt = `${promptWriterLine('"ben" (member)')}\n\nFix login`
  expect(normalizeTitleText(prompt)).toBe('Fix login')
  expect(normalizeTitleText(prompt.slice(0, 50))).toBeNull()
  const titles: string[] = []
  const tracker = new AcpSessionTitleTracker()
  for (const title of [prompt.slice(0, 50), `${prompt} now`]) {
    tracker.observeUpdate({
      sessionId: 'chat',
      providerSessionId: 'p',
      update: { sessionUpdate: 'session_info_update', title },
      live: true,
      resumed: false,
      requestedRename: null,
      onTitleChanged: (_id, next) => void titles.push(next)
    })
  }
  expect(titles).toEqual(['Fix login now'])
})
