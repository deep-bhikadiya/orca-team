import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { agentSessionRecordFixture } from '../../../shared/agent-session/lifecycle/records/agent-session-record.test-fixture'
import { EVERY_AGENT_CHAT } from '../../../shared/native-chat/every-agent-chat.test-fixture'
import { setStructuredAgentSessionHost } from '../../native-chat/agent-session-wire/host/structured-agent-session-registry'
import { structuredAgentRuntimeMetadata } from '../../runtime/agent-session/installation/structured-agent-runtime-metadata'
import { resolveStructuredAgentSessionAdoptionForCreate } from '../../runtime/agent-session/ownership/structured-agent-session-create-adoption'
import { runWithActiveRpcCaller } from '../../runtime/rpc/callers/active-call'
import {
  attachParams,
  request,
  STRUCTURED_CLIENT
} from '../../runtime/rpc/methods/structured-sessions/protocol/structured-agent-session-rpc-client.test-fixture'
import {
  clearStructuredHostStub,
  dispatcher,
  hostStub
} from '../../runtime/rpc/methods/structured-sessions/protocol/structured-agent-session-rpc.test-fixture'
import { StructuredSessionResumeCheck } from '../../runtime/session-tabs/chat/structured-session-resume-check'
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
    [laptop('mia'), laptop('ben')],
    [{ userId: 'mia', projectId: 'repo-a' }]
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
  clearStructuredHostStub()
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
  const findTranscript = () => Promise.reject(refused)
  const { assertFolder } = StructuredSessionResumeCheck.prototype
  const asked = ['id:alpha', 'codex', 'a']
  await expect(Reflect.apply(assertFolder, { findTranscript }, asked)).rejects.toBe(refused)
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

it("finds a person's own conversation for a new chat, and refuses a colleague's", async () => {
  const id = '0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d'
  const claude = join(files, 'claude')
  const saved = join(claude, 'projects', project.replaceAll(/[^a-zA-Z0-9]/g, '-'))
  mkdirSync(saved, { recursive: true })
  const transcriptPath = join(saved, `${id}.jsonl`)
  const line = {
    type: 'user',
    sessionId: id,
    cwd: project,
    message: { role: 'user', content: 'x' }
  }
  writeFileSync(transcriptPath, `${JSON.stringify(line)}\n`)
  const transcriptImport = structuredAgentRuntimeMetadata('claude')?.transcriptImport
  if (!transcriptImport) {
    throw new Error('Claude must have saved conversations')
  }
  // What `agentSession.create` calls when somebody opens a saved conversation as a chat.
  const open = () =>
    resolveStructuredAgentSessionAdoptionForCreate({
      settings: {},
      agent: 'claude',
      transcriptImport,
      providerSessionId: id,
      selectedAccountHome: { variable: 'CLAUDE_CONFIG_DIR', path: claude },
      launchEnv: {},
      workspaceCwd: project,
      conversationName: 'Saved'
    })
  await expect(as('mia', open)).resolves.toMatchObject({ transcriptPath })
  await expect(as('ben', open)).rejects.toMatchObject({
    refusal: { message: expect.stringContaining('belongs to someone else') }
  })
})

it.each(['agentSession.ensure', 'agentSession.create'])(
  '%s takes a saved conversation from a member only for a chat that is on record',
  async (method) => {
    const host = hostStub()
    setStructuredAgentSessionHost(host)
    // The next check after ours, so a call that got past ours is told something else.
    vi.mocked(host.reads.supportsCreate).mockReturnValue(false)
    const location = { ...attachParams().location, workspaceId: `repo-a::${project}` }
    const store = { getConversation: () => null, latestClearedFrom: () => null }
    const refusalOf = async (deviceId: string) => {
      const settings = { nativeChatProviders: EVERY_AGENT_CHAT }
      const server = {
        openAgentSessionRecordStore: async () => store,
        getRuntimeId: () => 'server',
        pairedDeviceName: () => null,
        getClientSettings: () => settings,
        requireStore: () => ({ getSettings: () => settings })
      }
      const reply = await dispatcher({ parts: { host: server } }).dispatch(
        request(method, attachParams({ location })),
        {
          ...STRUCTURED_CLIENT,
          caller: { kind: 'paired-device', deviceId },
          callerScope: { kind: 'runtime-paired', grants: [], teamDeviceIds: [deviceId] }
        }
      )
      return /agent_session_identity_required|hostUnsupported/.exec(JSON.stringify(reply))?.[0]
    }
    expect(await refusalOf('mia-laptop')).toBe('agent_session_identity_required')
    expect(await refusalOf('olivias-laptop')).toBe('hostUnsupported')
    vi.mocked(host.deps.store.getRecord).mockReturnValue(agentSessionRecordFixture())
    expect(await refusalOf('mia-laptop')).toBe('hostUnsupported')
  }
)
