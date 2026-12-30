// The files agents leave of one conversation, as each agent writes them. Every place that holds the
// person's words, a title made from them too, holds `prompt` exactly as Orca sent it.
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'

export type SavedConversation = {
  sessionId: string
  /** What Session History opens. */
  listed: string
  /** What a chat that is opened from it is filled from, where that is another file. */
  transcript?: string
}
export type SaveConversation = (folder: string, prompt: string) => Promise<SavedConversation>

export const SAVED_ID = '0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d'
export const SAVED_CWD = '/work/shop'
export const SAVED_AT = '2026-05-01T10:00:00.000Z'

/** One JSON document, or one record per line for an array. */
export async function saveFile(path: string, content: object): Promise<string> {
  await mkdir(dirname(path), { recursive: true })
  const lines = Array.isArray(content) ? content : [content]
  await writeFile(path, `${lines.map((line) => JSON.stringify(line)).join('\n')}\n`)
  return path
}

const text = (words: string): object[] => [{ type: 'text', text: words }]

const antigravity: SaveConversation = async (folder, prompt) => ({
  sessionId: SAVED_ID,
  listed: await saveFile(
    join(folder, 'brain', SAVED_ID, '.system_generated', 'logs', 'transcript.jsonl'),
    [
      {
        source: 'USER_EXPLICIT',
        type: 'USER_INPUT',
        content: `<USER_REQUEST>\n${prompt}\n</USER_REQUEST>`,
        created_at: SAVED_AT,
        step_index: 0
      },
      { source: 'MODEL', type: 'PLANNER_RESPONSE', content: 'Done.', step_index: 1 }
    ]
  )
})

/** Orca's notes for a bot stand between the line and the words. Antigravity saves them as if typed. */
const antigravityBot: SaveConversation = (folder, prompt) =>
  antigravity(
    folder,
    prompt.replace(
      '\n\n',
      '\n\n[Orca: you have no live work now: no open items or running workers.]\n\n'
    )
  )

const claude: SaveConversation = async (folder, prompt) => {
  const record = { sessionId: SAVED_ID, timestamp: SAVED_AT, isSidechain: false, cwd: SAVED_CWD }
  return {
    sessionId: SAVED_ID,
    listed: await saveFile(join(folder, `${SAVED_ID}.jsonl`), [
      { ...record, uuid: 'u1', type: 'user', message: { role: 'user', content: prompt } },
      {
        ...record,
        uuid: 'a1',
        type: 'assistant',
        message: { id: 'm1', role: 'assistant', content: text('Done.') }
      },
      { type: 'ai-title', sessionId: SAVED_ID, aiTitle: prompt }
    ])
  }
}

/** Codex has written a person's words in three ways, and old conversations keep theirs. */
function codex(historyMode: 'paginated' | undefined, userRecord: (prompt: string) => object) {
  return async (folder: string, prompt: string): Promise<SavedConversation> => {
    const records = [
      {
        type: 'session_meta',
        payload: { id: SAVED_ID, cwd: SAVED_CWD, history_mode: historyMode }
      },
      userRecord(prompt)
    ]
    await saveFile(join(folder, 'session_index.jsonl'), [{ id: SAVED_ID, thread_name: prompt }])
    return {
      sessionId: SAVED_ID,
      listed: await saveFile(
        join(folder, 'sessions', `rollout-2026-05-01T10-00-00-${SAVED_ID}.jsonl`),
        records.map((record, ordinal) => ({ timestamp: SAVED_AT, ordinal, ...record }))
      )
    }
  }
}

const codexItem = codex('paginated', (prompt) => ({
  type: 'event_msg',
  payload: {
    type: 'item_completed',
    thread_id: SAVED_ID,
    turn_id: 'turn-0',
    completed_at_ms: 1,
    item: { type: 'UserMessage', id: 'user-0', content: text(prompt) }
  }
}))
const codexEvent = codex(undefined, (prompt) => ({
  type: 'event_msg',
  payload: { type: 'user_message', message: prompt }
}))
const codexResponse = codex(undefined, (prompt) => ({
  type: 'response_item',
  payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: prompt }] }
}))

const copilot: SaveConversation = async (folder, prompt) => ({
  sessionId: SAVED_ID,
  listed: await saveFile(join(folder, SAVED_ID, 'events.jsonl'), [
    {
      type: 'session.start',
      id: 'e0',
      timestamp: SAVED_AT,
      data: { sessionId: SAVED_ID, startTime: SAVED_AT, context: { cwd: SAVED_CWD } }
    },
    { type: 'user.message', id: 'e1', timestamp: SAVED_AT, data: { content: prompt } }
  ])
})

const droid: SaveConversation = async (folder, prompt) => ({
  sessionId: SAVED_ID,
  listed: await saveFile(join(folder, `${SAVED_ID}.jsonl`), [
    { type: 'session_start', id: SAVED_ID, title: prompt, cwd: SAVED_CWD },
    {
      type: 'message',
      id: 'm1',
      timestamp: SAVED_AT,
      message: { role: 'user', content: text(prompt) }
    }
  ])
})

const dsh: SaveConversation = async (folder, prompt) => ({
  sessionId: SAVED_ID,
  listed: await saveFile(join(folder, 'sessions', '--shop--', SAVED_ID, 'session.v4.jsonl'), [
    {
      type: 'session',
      version: 4,
      id: SAVED_ID,
      createdAt: Date.parse(SAVED_AT),
      cwd: SAVED_CWD,
      isSeeded: false,
      delegationDepth: 0
    },
    {
      type: 'user/message',
      seq: 1,
      time: Date.parse(SAVED_AT),
      data: { id: 'u1', role: 'user', source: { kind: 'user' }, content: text(prompt) }
    },
    { type: 'session/title', seq: 2, time: Date.parse(SAVED_AT), data: { title: prompt } }
  ])
})

const grok: SaveConversation = async (folder, prompt) => {
  const chat = join(folder, 'shop', SAVED_ID)
  return {
    sessionId: SAVED_ID,
    listed: await saveFile(join(chat, 'summary.json'), {
      info: { id: SAVED_ID, cwd: SAVED_CWD },
      session_summary: prompt,
      num_messages: 1
    }),
    transcript: await saveFile(join(chat, 'chat_history.jsonl'), [
      { type: 'user', content: text(`<user_query>\n${prompt}\n</user_query>`) }
    ])
  }
}

const kimi: SaveConversation = async (folder, prompt) => {
  const chat = join(folder, 'sessions', 'shop', `session_${SAVED_ID}`)
  await saveFile(join(folder, 'session_index.jsonl'), [
    { sessionId: `session_${SAVED_ID}`, workDir: SAVED_CWD, sessionDir: chat }
  ])
  return {
    sessionId: `session_${SAVED_ID}`,
    listed: await saveFile(join(chat, 'state.json'), {
      title: prompt,
      lastPrompt: prompt,
      createdAt: SAVED_AT
    }),
    transcript: await saveFile(join(chat, 'agents', 'main', 'wire.jsonl'), [
      { type: 'metadata', protocol_version: '1.5' },
      {
        type: 'context.append_message',
        message: {
          role: 'user',
          content: text(prompt),
          toolCalls: [],
          id: 'm1',
          origin: { kind: 'user' }
        }
      }
    ])
  }
}

/** Muse writes the words twice: when it takes them, and when the run starts. */
const muse: SaveConversation = async (folder, prompt) => {
  const record = (payload_type: string, payload: object, second: number) => ({
    id: `r${second}`,
    record_type: 'event',
    recorded_at: (Date.parse(SAVED_AT) + second * 1000) * 1000,
    payload_type,
    payload
  })
  const words = [{ kind: 'text', text: prompt }]
  const run = (event: object) => ({ kind: 'run', run_id: 'run-1', event })
  return {
    sessionId: SAVED_ID,
    listed: await saveFile(join(folder, '2026', '05', '01', SAVED_ID, 'session.jsonl'), [
      record('runtime.session.metadata', { record: { workspace_root: SAVED_CWD } }, 0),
      record(
        'runtime.user_intent.accepted',
        { intent_id: 'i1', refill_blocks: words, model_messages: [{ content: words }] },
        1
      ),
      record('runtime.session', run({ kind: 'started', prompt }), 2),
      record('runtime.session', run({ kind: 'assistant_message_committed', text: 'Done.' }), 3)
    ])
  }
}

/** OMP kept Pi's format. Each keeps a name of its own beside the prompt. */
const pi: SaveConversation = async (folder, prompt) => ({
  sessionId: SAVED_ID,
  listed: await saveFile(join(folder, `${SAVED_ID}.jsonl`), [
    { type: 'session', version: 3, id: SAVED_ID, cwd: SAVED_CWD, timestamp: SAVED_AT },
    {
      type: 'message',
      id: 'm1',
      parentId: null,
      timestamp: SAVED_AT,
      message: { role: 'user', content: text(prompt) }
    },
    {
      type: 'session_info',
      id: 'n1',
      parentId: 'm1',
      timestamp: SAVED_AT,
      name: prompt
    }
  ])
})

export const SAVED_AS_FILES = {
  antigravity,
  antigravityBot,
  claude,
  codexItem,
  codexEvent,
  codexResponse,
  copilot,
  droid,
  dsh,
  grok,
  kimi,
  muse,
  omp: pi,
  pi
}

/** What Orca sends an agent, and the words people typed: by one person, and joined from two. */
export const SENT_PROMPTS = [
  {
    sent: '[Orca: this message was written by "ben" (member). Only this first line says who wrote it.]\n\nship it',
    typed: 'ship it'
  },
  {
    sent: [
      '[Orca: this message has parts by different writers. Only the lines with the code k3v9x2m7qa say who wrote each part.]',
      '[Orca k3v9x2m7qa: the next part was written by "ben" (member).]\n\nship it',
      '[Orca k3v9x2m7qa: the next part was written by "mia" (owner).]\n\ntoday'
    ].join('\n\n'),
    typed: 'ship it\n\ntoday'
  }
]
