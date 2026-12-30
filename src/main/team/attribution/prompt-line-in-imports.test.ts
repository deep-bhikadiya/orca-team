import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import {
  CLI_CONVERSATION_ADOPTING_AGENTS,
  type CliConversationRowAgent
} from '../../../shared/agent-session/view/structured-agent-cli-conversation-adoption'
import { prepareLegacyTranscriptImport } from '../../native-chat/agent-session-journal/history-import/journal-legacy-import'
// Has this file run on Node, as the app does: the SQLite that Bun finds on a Mac is too old for Hermes.
import '../../sqlite/sync-database'
import { SAVED_IN_DATABASES } from './saved-conversation-databases.test-support'
import {
  SAVED_AS_FILES,
  SENT_PROMPTS,
  type SaveConversation
} from './saved-conversations.test-support'

vi.mock(
  '../../ai-vault/scanners/opencode/reader-transport/session-scanner-opencode-sqlite-shared-client',
  async () =>
    (await import('./saved-conversation-databases.test-support')).readDatabasesInThisProcess()
)

// Written by hand on purpose: an agent that upstream adds here needs a saved conversation of its own,
// or nobody would see that its chats show Orca's line.
const SAVED = {
  antigravity: [SAVED_AS_FILES.antigravity, SAVED_AS_FILES.antigravityBot],
  claude: [SAVED_AS_FILES.claude],
  codex: [SAVED_AS_FILES.codexItem, SAVED_AS_FILES.codexEvent],
  copilot: [SAVED_AS_FILES.copilot],
  droid: [SAVED_AS_FILES.droid],
  dsh: [SAVED_AS_FILES.dsh],
  grok: [SAVED_AS_FILES.grok],
  hermes: [SAVED_IN_DATABASES.hermes],
  kimi: [SAVED_AS_FILES.kimi],
  muse: [SAVED_AS_FILES.muse],
  omp: [SAVED_AS_FILES.omp],
  opencode: [SAVED_IN_DATABASES.opencode],
  opencode2: [SAVED_IN_DATABASES.opencode2],
  pi: [SAVED_AS_FILES.pi],
  zcode: [SAVED_IN_DATABASES.zcode]
} satisfies Record<CliConversationRowAgent, readonly SaveConversation[]>

let folder: string
beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), 'orca-line-in-imports-'))
})
afterAll(() => rm(folder, { recursive: true, force: true }))

it('has a saved conversation of every agent whose conversations open as chats', () => {
  expect(
    Object.keys(SAVED).toSorted(),
    'Upstream added or removed an agent whose saved conversations open as chats. Add how it saves a prompt to saved-conversations.test-support.ts and to SAVED here.'
  ).toEqual(Object.keys(CLI_CONVERSATION_ADOPTING_AGENTS).toSorted())
})

it.each(
  Object.entries(SAVED).flatMap(([agent, ways]) =>
    ways.map((save, way) => ({ agent, format: way + 1, save }))
  )
)(
  'shows only what people typed in a chat opened from a saved $agent conversation, format $format',
  async ({ agent, save }) => {
    const shown: unknown[] = []
    for (const { sent } of SENT_PROMPTS) {
      const saved = await save(await mkdtemp(join(folder, 'agent-')), sent)
      const filePath = saved.transcript ?? saved.listed
      const chat = await prepareLegacyTranscriptImport({
        agent,
        sessionId: saved.sessionId,
        options: { filePath, codexSessionsDirs: [dirname(filePath)] }
      })
      if (!chat.ok) {
        throw new Error(chat.error)
      }
      shown.push(
        chat.items.flatMap(({ body }) =>
          body.kind === 'message' && body.role === 'user' ? [body.blocks] : []
        )
      )
    }
    expect(shown).toEqual(SENT_PROMPTS.map(({ typed }) => [[{ type: 'text', text: typed }]]))
  }
)
