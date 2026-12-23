import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { runWithActiveRpcCaller } from '../../runtime/rpc/callers/active-call'
import { OrcaRuntimeWithStructuredResumeFolderCheck } from '../../runtime/session-tabs/chat/structured-session-resume-folder-check'
import { ChatMoves, setChatMoves } from '../accounts/chat-moves'
import type { TeamUser } from '../store/team-store-types'
import {
  admitClientSuppliedChat,
  admitTeamAdoption,
  isTeamAdoptionRefusal,
  setConversationAccounts
} from './team-adoption'
import { TeamDirectory, setActiveTeamDirectory } from './team-directory'

const base = realpathSync(mkdtempSync(join(tmpdir(), 'orca-team-adoption-')))
const project = join(base, 'alpha')
const platform = process.platform
const me = process.getuid?.() ?? 0
const files = join(base, 'files')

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
const laptop = (userId: string) => ({
  deviceId: `${userId}-laptop`,
  userId,
  label: null,
  linkedAt: 0,
  linkedBy: null,
  revokedAt: null
})
const as = <T>(userId: string, run: () => T): T =>
  runWithActiveRpcCaller({ kind: 'paired-device', deviceId: `${userId}-laptop` }, run)

function listFolders(account: number): void {
  const folders = [{ path: project, account, env: {}, replacedEnv: {} }]
  const list = join(base, 'orca-team', 'folder-accounts.json')
  writeFileSync(list, JSON.stringify({ helper: '/helper', folders, padding: String(account) }))
}
function conversation(name: string, cwd: string): string {
  const meta = {
    type: 'session_meta',
    payload: { id: name, cwd, history_base: { thread_id: 'x' } }
  }
  writeFileSync(join(files, name), `${JSON.stringify(meta)}\n`)
  return join(files, name)
}

beforeEach(() => {
  for (const folder of [project, files, join(base, 'orca-team')]) {
    mkdirSync(folder, { recursive: true })
  }
  listFolders(30_001)
  vi.stubEnv('ORCA_TEAM_ACCOUNTS', '1')
  vi.stubEnv('ORCA_USER_DATA_PATH', base)
  Object.defineProperty(process, 'platform', { value: 'linux' })
  const directory = new TeamDirectory()
  directory.replace(
    [user('owner', 'owner'), user('mia', 'member'), user('ben', 'member')],
    [laptop('mia'), laptop('ben')]
  )
  setActiveTeamDirectory(directory)
  // The files here are this account's, so it stands for Mia's.
  setConversationAccounts((userId) => (userId === 'mia' ? [me] : [me + 1]))
  setChatMoves(
    new ChatMoves(
      join(base, 'moves'),
      () => [],
      async () => [
        { path: project, account: 30_001 },
        { path: join(base, 'alpha-tree'), account: 30_001 },
        { path: join(base, 'beta'), account: 30_002 }
      ]
    )
  )
})
afterEach(() => {
  Object.defineProperty(process, 'platform', { value: platform })
  vi.unstubAllEnvs()
  setActiveTeamDirectory(null)
  setConversationAccounts(null)
  setChatMoves(null)
  rmSync(base, { recursive: true, force: true })
})

it("opens a person's own conversation or the project's as a chat, and nobody else's", async () => {
  const input = {
    agent: 'claude',
    transcriptPath: conversation('a', project),
    workspaceCwd: project
  }
  await as('mia', () => admitTeamAdoption(input))
  const refused = await as('ben', () => admitTeamAdoption(input)).catch((error: unknown) => error)
  expect(refused).toMatchObject({ refusal: { message: expect.stringContaining('someone else') } })
  expect(isTeamAdoptionRefusal(refused)).toBe(true)
  // Asked before the app closes the terminal, also for Codex, which has no folder check of its own.
  const findStructuredResumeTranscript = () => Promise.reject(refused)
  const { assertStructuredAdoptionFolder } = OrcaRuntimeWithStructuredResumeFolderCheck.prototype
  const asked = ['id:alpha', 'codex', 'a']
  await expect(
    Reflect.apply(assertStructuredAdoptionFolder, { findStructuredResumeTranscript }, asked)
  ).rejects.toBe(refused)
  // Now the file is the project's.
  listFolders(me)
  await as('ben', () => admitTeamAdoption(input))
})

it('opens a Codex conversation only in the project it was held in', async () => {
  const open = (cwd: string) =>
    as('mia', () =>
      admitTeamAdoption({
        agent: 'codex',
        transcriptPath: conversation('rollout.jsonl', cwd),
        workspaceCwd: project
      })
    )
  await open(join(project, 'src'))
  await open(join(base, 'alpha-tree'))
  await expect(open(join(base, 'beta'))).rejects.toThrow()
})

it('takes the saved conversation of a new chat from no member', () => {
  const caller = { kind: 'paired-device', deviceId: 'mia-laptop' } as const
  expect(() => admitClientSuppliedChat(false, caller)).toThrow()
  expect(() => admitClientSuppliedChat(true, caller)).not.toThrow()
  vi.stubEnv('ORCA_TEAM_ACCOUNTS', '')
  expect(() => admitClientSuppliedChat(false, caller)).not.toThrow()
})
