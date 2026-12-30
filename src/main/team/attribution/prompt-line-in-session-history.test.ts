import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import {
  AI_VAULT_AGENTS,
  type AiVaultAgent
} from '../../../shared/ai-vault/contracts/ai-vault-types'
import { REGISTERED_STRUCTURED_AGENTS } from '../../agent-launch/agent-launch-support-place'
import { parseAgentSessionFile } from '../../ai-vault/parsing/session-scanner-agent-parser'
import { readAiVaultFirstUserPrompt } from '../../ai-vault/prompts/session-first-user-prompt-read'
// Has this file run on Node, as the app does: the SQLite that Bun finds on a Mac is too old for Hermes.
import '../../sqlite/sync-database'
import type { TranscriptMessage } from '../../ai-vault/transcripts/session-transcript-consumers'
import { SAVED_IN_DATABASES } from './saved-conversation-databases.test-support'
import {
  SAVED_AS_FILES,
  SAVED_AT,
  SENT_PROMPTS,
  type SaveConversation
} from './saved-conversations.test-support'
import { SAVED_HISTORY } from './saved-history.test-support'

vi.mock(
  '../../ai-vault/scanners/opencode/reader-transport/session-scanner-opencode-sqlite-shared-client',
  async () =>
    (await import('./saved-conversation-databases.test-support')).readDatabasesInThisProcess()
)

type Place = 'title' | 'preview' | 'firstPrompt' | 'lastPrompt' | 'search'
type Saved = { save: SaveConversation; shownIn: readonly Place[] }

const everywhere = (save: SaveConversation, ...more: Place[]): Saved => ({
  save,
  shownIn: ['title', 'preview', 'firstPrompt', 'search', ...more]
})

// Written by hand on purpose: an agent that upstream adds here needs a row, or nobody would see that its
// history shows Orca's line. 'never a chat' is for one that Orca only runs in a terminal: it gets no line.
const SAVED = {
  antigravity: [everywhere(SAVED_AS_FILES.antigravity), everywhere(SAVED_AS_FILES.antigravityBot)],
  claude: [everywhere(SAVED_AS_FILES.claude)],
  cline: [everywhere(SAVED_HISTORY.cline)],
  codebuddy: [everywhere(SAVED_HISTORY.codebuddy)],
  codex: [
    everywhere(SAVED_AS_FILES.codexItem, 'lastPrompt'),
    everywhere(SAVED_AS_FILES.codexEvent, 'lastPrompt'),
    everywhere(SAVED_AS_FILES.codexResponse)
  ],
  copilot: [everywhere(SAVED_AS_FILES.copilot)],
  cursor: [everywhere(SAVED_HISTORY.cursor), { save: SAVED_HISTORY.cursorAcp, shownIn: ['title'] }],
  devin: [everywhere(SAVED_IN_DATABASES.devin), everywhere(SAVED_HISTORY.devinExport)],
  droid: [everywhere(SAVED_AS_FILES.droid)],
  dsh: [everywhere(SAVED_AS_FILES.dsh)],
  gemini: [everywhere(SAVED_HISTORY.gemini)],
  grok: [everywhere(SAVED_AS_FILES.grok), everywhere(SAVED_HISTORY.grokAgentHost)],
  hermes: [everywhere(SAVED_IN_DATABASES.hermes)],
  jcode: 'never a chat',
  kimi: [everywhere(SAVED_AS_FILES.kimi)],
  kiro: [everywhere(SAVED_HISTORY.kiro), everywhere(SAVED_HISTORY.kiro3)],
  muse: [everywhere(SAVED_AS_FILES.muse)],
  omp: [everywhere(SAVED_AS_FILES.omp)],
  openclaw: 'never a chat',
  opencode: [
    everywhere(SAVED_IN_DATABASES.opencode),
    everywhere(SAVED_HISTORY.opencodeFiles),
    { save: SAVED_HISTORY.opencodeSummaries, shownIn: ['title', 'preview'] }
  ],
  opencode2: [everywhere(SAVED_IN_DATABASES.opencode2)],
  pi: [everywhere(SAVED_AS_FILES.pi)],
  'prime-agent': 'never a chat',
  qoder: 'never a chat',
  rovo: 'never a chat',
  zcode: [everywhere(SAVED_IN_DATABASES.zcode)]
} satisfies Record<AiVaultAgent, readonly Saved[] | 'never a chat'>

let folder: string
beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), 'orca-line-in-history-'))
})
afterAll(() => rm(folder, { recursive: true, force: true }))

it('has a saved conversation of every agent that Session History lists and that chats run', () => {
  const help =
    'Upstream added an agent, or made one run chats. Add how it saves a prompt to one of the saved-*.test-support.ts files and to SAVED here, or "never a chat" if Orca only runs it in a terminal.'
  expect(Object.keys(SAVED).toSorted(), help).toEqual([...AI_VAULT_AGENTS].toSorted())
  expect(
    Object.entries(SAVED).flatMap(([agent, saved]) =>
      saved === 'never a chat' && REGISTERED_STRUCTURED_AGENTS.includes(agent) ? [agent] : []
    ),
    help
  ).toEqual([])
})

/** Every place where Session History shows or finds what the person wrote. */
async function shownInHistory(
  agent: AiVaultAgent,
  path: string,
  codexHome: string
): Promise<Partial<Record<Place, string[]>>> {
  const file = { path, mtimeMs: Date.parse(SAVED_AT), modifiedAt: SAVED_AT }
  const candidate = { agent, file, codexHome }
  const found: TranscriptMessage[] = []
  const listed = await parseAgentSessionFile(candidate, 'linux')
  await parseAgentSessionFile(candidate, 'linux', {
    active: true,
    push: (message) => void found.push(message)
  })
  const { prompt } = await readAiVaultFirstUserPrompt({ agent, filePath: path, codexHome })
  const byUser = (messages: readonly { role: string; text: string }[] = []): string[] =>
    messages.flatMap(({ role, text }) => (role === 'user' ? [text] : []))
  const places: [Place, string[]][] = [
    ['title', listed ? [listed.title] : []],
    ['preview', byUser(listed?.previewMessages)],
    ['firstPrompt', prompt ? [prompt] : []],
    ['lastPrompt', listed?.lastUserPrompt ? [listed.lastUserPrompt] : []],
    ['search', byUser(found)]
  ]
  // Titles and previews are one line, so a line break counts as a space.
  return Object.fromEntries(
    places.flatMap(([place, texts]) =>
      texts.length > 0 ? [[place, texts.map((text) => text.replace(/\s+/g, ' ').trim())]] : []
    )
  )
}

const isAgent = (agent: string): agent is AiVaultAgent =>
  AI_VAULT_AGENTS.some((known) => known === agent)

it.each(
  Object.entries(SAVED).flatMap(([agent, saved]) =>
    isAgent(agent) && saved !== 'never a chat'
      ? saved.map(({ save, shownIn }, way) => ({ agent, format: way + 1, save, shownIn }))
      : []
  )
)(
  'shows and finds only what people typed in the history of $agent, format $format',
  async ({ agent, save, shownIn }) => {
    for (const { sent, typed } of SENT_PROMPTS) {
      const home = await mkdtemp(join(folder, 'agent-'))
      const { listed } = await save(home, sent)
      const words = typed.replace(/\s+/g, ' ')
      expect(await shownInHistory(agent, listed, home)).toEqual(
        Object.fromEntries(shownIn.map((place) => [place, [words]]))
      )
    }
  }
)
