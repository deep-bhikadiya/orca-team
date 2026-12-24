// The same conversation (see saved-conversations.test-support.ts) in the files that only Session History
// reads: no chat is opened from them.
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import {
  SAVED_AT,
  SAVED_CWD,
  SAVED_ID,
  saveFile,
  type SaveConversation
} from './saved-conversations.test-support'

const at = Date.parse(SAVED_AT)

const cline: SaveConversation = async (folder, prompt) => {
  const chat = join(folder, SAVED_ID)
  await saveFile(join(chat, `${SAVED_ID}.messages.json`), {
    updated_at: SAVED_AT,
    messages: [{ role: 'user', ts: at, content: [{ type: 'text', text: prompt }] }]
  })
  return {
    sessionId: SAVED_ID,
    listed: await saveFile(join(chat, `${SAVED_ID}.json`), {
      session_id: SAVED_ID,
      cwd: SAVED_CWD,
      started_at: SAVED_AT,
      prompt
    })
  }
}

const codebuddy: SaveConversation = async (folder, prompt) => ({
  sessionId: SAVED_ID,
  listed: await saveFile(join(folder, `${SAVED_ID}.jsonl`), [
    {
      type: 'message',
      role: 'user',
      content: [{ type: 'input_text', text: prompt }],
      sessionId: SAVED_ID,
      timestamp: at,
      cwd: SAVED_CWD
    },
    { type: 'ai-title', aiTitle: prompt, sessionId: SAVED_ID }
  ])
})

/** Cursor's format, which Grok's agent host shares. */
const cursorRecords = (prompt: string): object[] => [
  {
    role: 'user',
    timestamp: SAVED_AT,
    message: { content: [{ type: 'text', text: `<user_query>\n${prompt}\n</user_query>` }] }
  }
]

const cursor: SaveConversation = async (folder, prompt) => ({
  sessionId: SAVED_ID,
  listed: await saveFile(join(folder, `${SAVED_ID}.jsonl`), cursorRecords(prompt))
})

/** Cursor's own database can't be read, so its title is all that is listed. */
const cursorAcp: SaveConversation = async (folder, prompt) => {
  const chat = join(folder, 'acp-sessions', SAVED_ID)
  await saveFile(join(chat, 'meta.json'), { schemaVersion: 1, cwd: SAVED_CWD, title: prompt })
  const listed = join(chat, 'store.db')
  await writeFile(listed, '')
  return { sessionId: SAVED_ID, listed }
}

const devinExport: SaveConversation = async (folder, prompt) => ({
  sessionId: SAVED_ID,
  listed: await saveFile(join(folder, `${SAVED_ID}.json`), {
    session_id: SAVED_ID,
    working_directory: SAVED_CWD,
    steps: [{ source: 'user', message: prompt, timestamp: SAVED_AT }]
  })
})

const gemini: SaveConversation = async (folder, prompt) => ({
  sessionId: SAVED_ID,
  listed: await saveFile(join(folder, `session-${SAVED_ID}.jsonl`), [
    { sessionId: SAVED_ID, startTime: SAVED_AT, lastUpdated: SAVED_AT },
    { id: 'm1', type: 'user', timestamp: SAVED_AT, content: [{ text: prompt }] }
  ])
})

const grokAgentHost: SaveConversation = async (folder, prompt) => ({
  sessionId: SAVED_ID,
  listed: await saveFile(
    join(
      folder,
      'agent-host',
      'projects',
      'shop',
      'agent-transcripts',
      SAVED_ID,
      `${SAVED_ID}.jsonl`
    ),
    cursorRecords(prompt)
  )
})

const kiro: SaveConversation = async (folder, prompt) => {
  await saveFile(join(folder, `${SAVED_ID}.jsonl`), [
    {
      kind: 'Prompt',
      data: { content: [{ kind: 'text', data: prompt }], meta: { timestamp: at / 1000 } }
    }
  ])
  return {
    sessionId: SAVED_ID,
    listed: await saveFile(join(folder, `${SAVED_ID}.json`), {
      session_id: SAVED_ID,
      cwd: SAVED_CWD,
      title: prompt,
      created_at: SAVED_AT
    })
  }
}

const kiro3: SaveConversation = async (folder, prompt) => {
  const sessionId = `sess_${SAVED_ID}`
  const chat = join(folder, 'sessions', '5fab923ac92fb45c', sessionId)
  await saveFile(join(chat, 'messages.jsonl'), [
    { id: 'm1', timestamp: SAVED_AT, payload: { type: 'user', content: prompt, images: [] } }
  ])
  return {
    sessionId,
    listed: await saveFile(join(chat, 'session.json'), {
      schemaVersion: '1',
      id: sessionId,
      title: prompt,
      workspacePaths: [SAVED_CWD],
      createdAt: SAVED_AT
    })
  }
}

/** OpenCode's files from before its database. It names a turn after the prompt, in `summary`. */
function opencodeFiles(withParts: boolean): SaveConversation {
  return async (folder, prompt) => {
    const storage = join(folder, 'storage')
    await saveFile(join(storage, 'message', SAVED_ID, 'msg_1.json'), {
      id: 'msg_1',
      role: 'user',
      time: { created: at },
      summary: { title: prompt }
    })
    await mkdir(join(storage, 'part', 'msg_1'), { recursive: true })
    if (withParts) {
      await saveFile(join(storage, 'part', 'msg_1', 'prt_1.json'), { type: 'text', text: prompt })
    }
    return {
      sessionId: SAVED_ID,
      listed: await saveFile(join(storage, 'session', 'shop', `${SAVED_ID}.json`), {
        id: SAVED_ID,
        directory: SAVED_CWD,
        time: { created: at, updated: at }
      })
    }
  }
}

export const SAVED_HISTORY = {
  cline,
  codebuddy,
  cursor,
  cursorAcp,
  devinExport,
  gemini,
  grokAgentHost,
  kiro,
  kiro3,
  opencodeFiles: opencodeFiles(true),
  opencodeSummaries: opencodeFiles(false)
}
