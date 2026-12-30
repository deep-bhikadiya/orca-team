// The same conversation (see saved-conversations.test-support.ts) from agents that keep a database.
import { join } from 'node:path'
import { buildOpenCodeSqliteCandidatePath } from '../../../shared/agent-session/lifecycle/provider-handles/opencode-sqlite-session-path'
import { openDevinSessionsFixture } from '../../ai-vault/scanners/devin/session-scanner-devin-sqlite.test-fixture'
import { writeOpenCodeSqliteDatabase } from '../../ai-vault/scanners/opencode/sqlite/session-scanner-opencode-sqlite-fixture'
import Database from '../../sqlite/sync-database'
import {
  SAVED_AT,
  SAVED_CWD,
  SAVED_ID,
  type SaveConversation,
  type SavedConversation
} from './saved-conversations.test-support'

const at = Date.parse(SAVED_AT)

const saved = (dbPath: string): SavedConversation => ({
  sessionId: SAVED_ID,
  listed: buildOpenCodeSqliteCandidatePath(dbPath, SAVED_ID),
  transcript: dbPath
})

const devin: SaveConversation = async (folder, prompt) => {
  const dbPath = join(folder, 'sessions.db')
  const db = openDevinSessionsFixture(dbPath)
  db.prepare(
    `INSERT INTO sessions (id, working_directory, backend_type, model, agent_mode, created_at,
       last_activity_at, title, main_chain_id) VALUES (?, ?, 'local', 'm', 'code', ?, ?, ?, 1)`
  ).run(SAVED_ID, SAVED_CWD, at / 1000, at / 1000, prompt)
  db.prepare(
    'INSERT INTO message_nodes (session_id, node_id, chat_message, created_at) VALUES (?, 1, ?, ?)'
  ).run(
    SAVED_ID,
    JSON.stringify({ role: 'user', content: prompt, metadata: { is_user_input: true } }),
    at / 1000
  )
  db.close()
  return saved(dbPath)
}

const hermes: SaveConversation = async (folder, prompt) => {
  const dbPath = join(folder, 'state.db')
  const db = new Database(dbPath)
  db.exec(`CREATE TABLE sessions (id TEXT, parent_session_id TEXT, started_at REAL, title TEXT);
    CREATE TABLE messages (id INTEGER, session_id TEXT, role TEXT, content TEXT, timestamp REAL)`)
  db.prepare('INSERT INTO sessions VALUES (?, NULL, ?, ?)').run(SAVED_ID, at / 1000, prompt)
  db.prepare("INSERT INTO messages VALUES (1, ?, 'user', ?, ?)").run(SAVED_ID, prompt, at / 1000)
  db.close()
  return saved(dbPath)
}

/** ZCode kept OpenCode's tables, in a file of another name. */
const opencodeTables =
  (fileName: string): SaveConversation =>
  async (folder, prompt) => {
    const dbPath = join(folder, fileName)
    writeOpenCodeSqliteDatabase(dbPath, [
      {
        id: SAVED_ID,
        title: prompt,
        directory: SAVED_CWD,
        turns: [
          { role: 'user', parts: [prompt] },
          { role: 'assistant', parts: ['Done.'] }
        ]
      }
    ])
    return saved(dbPath)
  }

const opencode2: SaveConversation = async (folder, prompt) => {
  const dbPath = join(folder, 'opencode-next.db')
  const db = new Database(dbPath)
  db.exec(`CREATE TABLE session_v2 (id TEXT PRIMARY KEY, directory TEXT, title TEXT,
      time_created INTEGER, time_updated INTEGER);
    CREATE TABLE session_message (id TEXT PRIMARY KEY, session_id TEXT, type TEXT, seq INTEGER,
      time_created INTEGER, time_updated INTEGER, data TEXT)`)
  db.prepare('INSERT INTO session_v2 VALUES (?, ?, ?, ?, ?)').run(
    SAVED_ID,
    SAVED_CWD,
    prompt,
    at,
    at
  )
  db.prepare("INSERT INTO session_message VALUES ('m1', ?, 'user', 1, ?, ?, ?)").run(
    SAVED_ID,
    at,
    at,
    JSON.stringify({ id: 'm1', type: 'user', text: prompt, time: { created: at } })
  )
  db.close()
  return saved(dbPath)
}

export const SAVED_IN_DATABASES = {
  devin,
  hermes,
  opencode: opencodeTables('opencode.db'),
  opencode2,
  zcode: opencodeTables('db.sqlite')
}

/** The database reader's real code, without the worker file that only a build makes. */
export async function readDatabasesInThisProcess() {
  const { OpenCodeSqliteWorkerClient } =
    await import('../../ai-vault/scanners/opencode/reader-transport/session-scanner-opencode-sqlite-worker-client')
  const { handleOpenCodeSqliteRequest } =
    await import('../../ai-vault/scanners/opencode/reader-transport/session-scanner-opencode-sqlite-dispatch')
  const { inProcessWorker } = await import('../../worker-threads/in-process-worker.test-fixture')
  const client = new OpenCodeSqliteWorkerClient({
    workerFactory: inProcessWorker(handleOpenCodeSqliteRequest).factory
  })
  return { getNativeOpenCodeSqliteClient: async () => client }
}
