import { execFileSync } from 'node:child_process'
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { agentJournalSubmissionKey } from '../../../shared/agent-session/journal/agent-session-journal-item-key'
import type { StructuredAgentSessionHostDeps } from '../../native-chat/agent-session-wire/host/structured-agent-session-host-types'
import { migrateJournalDomainSchema } from '../../native-chat/agent-session-journal/database/journal-domain-schema'
import { readJournalSqlDatabase } from '../../native-chat/agent-session-journal/chat-reads/journal-sql-database-read'
import { applyJournalWriterEffect } from '../../native-chat/agent-session-journal/journal-writer-effects'
import {
  createStructuredAgentSessionRewindCheckpoints,
  type StructuredAgentSessionRewindCheckpoints
} from '../../native-chat/checkpoints/rewind-checkpoint-host'
import type { RewindCheckpointEffect } from '../../native-chat/checkpoints/rewind-checkpoint-schema'
import Database from '../../sqlite/sync-database'
import { setProjectChats } from './project-chats'

// Real repositories and Git. The helper that starts Git under the project's account runs it as this one, and
// notes the rights of the folder that Git is to save new objects in.
const base = realpathSync(mkdtempSync(join(tmpdir(), 'orca-rewind-in-projects-')))
const [alpha, beta] = [join(base, 'alpha'), join(base, 'beta')]
const helper = join(base, 'helper')
const notes = join(base, 'notes')
const platform = process.platform
const CHAT = '0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d'
const ITEM = agentJournalSubmissionKey('first')

const git = (cwd: string, ...args: string[]): string =>
  execFileSync('git', ['-c', 'user.name=Mia', '-c', 'user.email=mia@example.com', ...args], {
    cwd,
    encoding: 'utf8'
  }).trim()
const snapshotsIn = (project: string): string =>
  git(project, 'for-each-ref', '--format=%(refname)', 'refs/orca/checkpoints')
const plan = (project: string): string => readFileSync(join(project, 'plan.txt'), 'utf8')

function chatOf(project: string): StructuredAgentSessionRewindCheckpoints {
  const effect = (operation: RewindCheckpointEffect) =>
    applyJournalWriterEffect(db, '', { kind: 'rewind-checkpoints', operation })
  const readFields = {
    checkpointFolder: (_location: unknown, folder: string) => folder,
    store: {
      getRecord: () => ({
        provider: 'claude',
        launchDirectory: project,
        location: { workspaceId: 'alpha', wslDistro: null }
      })
    },
    agents: { registration: () => ({ definition: { capabilities: { rewind: true } } }) },
    journalDatabase: {
      readOnly: false,
      isClosed: false,
      readers: {
        database: async (request: Parameters<typeof readJournalSqlDatabase>[1]) =>
          readJournalSqlDatabase(db, request)
      },
      effects: async ([{ operation }]: [{ operation: RewindCheckpointEffect }]) => [
        effect(operation)
      ]
    },
    logger: { info: () => {}, warn: () => {}, error: () => {} }
  }
  return createStructuredAgentSessionRewindCheckpoints(() => ({
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: snapshots read only these fields of the host.
    deps: readFields as unknown as StructuredAgentSessionHostDeps,
    sessions: new Map(),
    runtimeState: { hasDeliveryWork: () => false },
    clientDelivery: { childWorkOpen: () => false },
    now: () => 1
  }))
}

/** What a program of the project's can do: put a link where the chat's folder was. */
function putLinkInPlaceOfAlpha(): void {
  renameSync(alpha, join(base, 'alpha-before'))
  symlinkSync(beta, alpha)
}

let db: Database.Database
beforeEach(() => {
  mkdirSync(join(base, 'orca-team'), { recursive: true })
  for (const project of [alpha, beta]) {
    mkdirSync(project)
    writeFileSync(join(project, 'plan.txt'), 'first\n')
    git(project, 'init', '-q', '-b', 'main')
    git(project, 'add', '.')
    git(project, 'commit', '-q', '-m', 'Start')
    // Without a change, a snapshot is only a new name for the last commit.
    writeFileSync(join(project, 'plan.txt'), 'second\n')
  }
  const note = `[ -z "$GIT_OBJECT_DIRECTORY" ] || ls -ld "$GIT_OBJECT_DIRECTORY" >>'${notes}'`
  writeFileSync(helper, `#!/bin/sh\n${note}\nshift 2\nexec "$@"\n`, { mode: 0o755 })
  const folders = [alpha, beta].map((path, at) => {
    return { path, account: 30_001 + at, env: {}, replacedEnv: {} }
  })
  writeFileSync(
    join(base, 'orca-team', 'folder-accounts.json'),
    JSON.stringify({ helper, folders })
  )
  vi.stubEnv('ORCA_TEAM_ACCOUNTS', '1')
  vi.stubEnv('ORCA_USER_DATA_PATH', base)
  vi.stubEnv('ORCA_CHILD_PROCESS_WORKER_DISABLED', '1')
  Object.defineProperty(process, 'platform', { value: 'linux' })
  setProjectChats({
    projectOf: () => 'alpha',
    accountFor: async () => 30_001,
    githubEnv: async () => ({})
  })
  db = new Database(':memory:')
  migrateJournalDomainSchema(db)
})
afterEach(() => {
  Object.defineProperty(process, 'platform', { value: platform })
  vi.unstubAllEnvs()
  setProjectChats(null)
  db.close()
  rmSync(base, { recursive: true, force: true })
})

it.skipIf(platform === 'win32')(
  "rewinds a project's files, with a snapshot that the project's own Git can write",
  async () => {
    const chat = chatOf(alpha)
    await chat.captureTurnBaseline(CHAT, 'first')
    expect(snapshotsIn(alpha)).toContain('refs/orca/checkpoints/')
    // Git runs under the project's account, so the folder must take the project's rights as it is made.
    const rights = readFileSync(notes, 'utf8').trim().split('\n')
    expect(rights.filter((line) => !line.startsWith('drwxr-x'))).toEqual([])

    writeFileSync(join(alpha, 'plan.txt'), "the agent's\n")
    expect(await chat.preflightRestoreForRewind(CHAT, ITEM)).toBeNull()
    expect(await chat.restoreForRewind(CHAT, ITEM, 'rewind-1')).toEqual({ ok: true })
    expect(plan(alpha)).toBe('second\n')
  }
)

it.skipIf(platform === 'win32')(
  "makes no snapshot of another project through a link in place of the chat's folder",
  async () => {
    putLinkInPlaceOfAlpha()
    await chatOf(alpha).captureTurnBaseline(CHAT, 'first')
    expect(snapshotsIn(beta)).toBe('')
  }
)

it.skipIf(platform === 'win32')(
  "leaves another project's files alone when a rewind meets such a link",
  async () => {
    const chat = chatOf(alpha)
    await chat.captureTurnBaseline(CHAT, 'first')
    const snapshot = snapshotsIn(alpha)
    git(beta, 'fetch', '-q', alpha, `${snapshot}:${snapshot}`)
    writeFileSync(join(beta, 'plan.txt'), "Sam's work\n")
    putLinkInPlaceOfAlpha()
    expect(await chat.restoreForRewind(CHAT, ITEM, 'rewind-1')).toMatchObject({ ok: false })
    expect(plan(beta)).toBe("Sam's work\n")
    // Asked before the conversation goes back, so that it doesn't go back without the files.
    expect(await chat.preflightRestoreForRewind(CHAT, ITEM)).not.toBeNull()
  }
)
