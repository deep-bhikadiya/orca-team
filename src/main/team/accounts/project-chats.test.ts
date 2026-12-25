import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { runWithActiveRpcCaller } from '../../runtime/rpc/callers/active-call'
import {
  currentTeamPerson,
  noteTeamChatStarter,
  setTeamSessionEnv,
  teamChatEnv
} from '../attribution/team-attribution'
import { recordTeamStarts } from '../attribution/team-start-records'
import { TeamDirectory, setActiveTeamDirectory } from '../authz/team-directory'
import { chatWriter, setChatWriterServer } from '../github/chat-writer'
import type { TeamUser } from '../store/team-store-types'
import { setProjectChats } from './project-chats'
import { providerLaunchForPerson } from './provider-launch'
import { isInChatsProject } from './ready-folder'

vi.mock('./chat-folder', () => ({ openChatFolder: async () => {} }))

const base = realpathSync(mkdtempSync(join(tmpdir(), 'orca-project-chats-')))
const [alpha, beta] = [join(base, 'alpha'), join(base, 'beta')]
const platform = process.platform
const CHAT = '0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d'
const NEW_CHAT = '1a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d'
const user = (id: string, role: TeamUser['role'], status: TeamUser['status']): TeamUser => ({
  id,
  email: `${id}@example.com`,
  displayName: id,
  gitName: null,
  gitEmail: null,
  role,
  status,
  hasPassword: true,
  createdAt: 0,
  updatedAt: 0,
  lastSignInAt: null
})
const githubEnv = vi.fn(async (sessionId: string, account: number) => ({
  GIT_CONFIG_PARAMETERS: `${sessionId} ${account}`
}))
let directory: TeamDirectory

beforeEach(() => {
  mkdirSync(join(base, 'orca-team'), { recursive: true })
  mkdirSync(alpha)
  mkdirSync(beta)
  const folders = [alpha, beta].map((path, at) => ({
    path,
    account: 30001 + at,
    env: {},
    replacedEnv: {}
  }))
  const list = join(base, 'orca-team', 'folder-accounts.json')
  writeFileSync(list, JSON.stringify({ helper: '/helper', folders }))
  vi.stubEnv('ORCA_TEAM_ACCOUNTS', '1')
  vi.stubEnv('ORCA_USER_DATA_PATH', base)
  Object.defineProperty(process, 'platform', { value: 'linux' })
  directory = new TeamDirectory()
  // Mia started the chat and has left since.
  directory.replace([user('owner', 'owner', 'active'), user('mia', 'member', 'removed')], [], [], {
    owners: [{ handle: CHAT, userId: 'mia' }]
  })
  setActiveTeamDirectory(directory)
  setTeamSessionEnv((person) => ({ GH_TOKEN: `token of ${person.id}`, ORCA_TEAM_ACCOUNT: '20001' }))
  setProjectChats({
    projectOf: (sessionId) =>
      sessionId === 'elsewhere' ? undefined : sessionId === 'spans-two' ? 'folder:both' : 'alpha',
    accountFor: async (project) => (project === 'folder:both' ? 'closed' : 30_001),
    githubEnv
  })
})
afterEach(() => {
  Object.defineProperty(process, 'platform', { value: platform })
  vi.unstubAllEnvs()
  setActiveTeamDirectory(null)
  setTeamSessionEnv(null)
  setProjectChats(null)
  setChatWriterServer(null)
  rmSync(base, { recursive: true, force: true })
})

it("runs a chat under its project's account without anyone's token, also after its starter left", async () => {
  const env = await runWithActiveRpcCaller({ kind: 'desktop' }, () => teamChatEnv(CHAT))
  expect(env).toMatchObject({
    ORCA_TEAM_ACCOUNT: '30001',
    GH_TOKEN: '',
    GIT_TERMINAL_PROMPT: '0',
    GIT_CONFIG_PARAMETERS: `${CHAT} 30001`
  })
  expect(Object.keys(env).filter((key) => /^GIT_(AUTHOR|COMMITTER)_/.test(key))).toEqual([])
  expect(JSON.stringify(env)).not.toContain('token of')
  await expect(teamChatEnv('elsewhere')).rejects.toThrow('no project folder of its own')
  await expect(teamChatEnv('spans-two')).rejects.toThrow('no project folder of its own')
})

it('waits a moment for GitHub when chats go on right after a restart', async () => {
  vi.useFakeTimers()
  try {
    githubEnv.mockRejectedValueOnce(new Error('Chats can not reach GitHub yet.'))
    const env = teamChatEnv(CHAT)
    await vi.advanceTimersByTimeAsync(1_000)
    expect(await env).toMatchObject({ ORCA_TEAM_ACCOUNT: '30001' })
  } finally {
    vi.useRealTimers()
  }
})

it('lets an `orca` command stand for nobody, whichever chat or terminal it names', () => {
  setChatWriterServer({ save: async () => {}, projectOf: () => 'alpha' })
  recordTeamStarts(directory, {
    recordTerminalOwner: async () => {},
    appendAudit: async () => 0
  })
  directory.noteTerminalOwner('term', 'owner')
  directory.noteTerminalOwner(CHAT, 'owner', { replace: true })
  const cli = { kind: 'local-cli' } as const
  const person = () => currentTeamPerson(directory)
  expect(runWithActiveRpcCaller(cli, person, CHAT)).toBeUndefined()
  expect(runWithActiveRpcCaller(cli, person, undefined, undefined, false, 'term')).toBeUndefined()
  // A chat it starts shows who started the first one, but may not use their GitHub.
  runWithActiveRpcCaller(cli, () => noteTeamChatStarter(NEW_CHAT), CHAT)
  expect(directory.terminalOwner(NEW_CHAT)?.id).toBe('owner')
  expect(chatWriter(NEW_CHAT)).toBeNull()
})

it("runs a helper under the account of the project it works in, and not its caller's", () => {
  const launch = { command: 'codex', args: ['app-server'], cwd: join(alpha, 'src') }
  const started = runWithActiveRpcCaller({ kind: 'desktop' }, () =>
    providerLaunchForPerson(launch, { GH_TOKEN: 'secret' })
  )
  expect(started.args.slice(0, 2)).toEqual(['30001', '--'])
  expect(started.env?.GH_TOKEN).toBe('')
  // One that forks or renames a chat names the account itself.
  const env = { ORCA_TEAM_ACCOUNT: '30001' }
  expect(providerLaunchForPerson({ ...launch, env }, { GH_TOKEN: 'secret' }).env?.GH_TOKEN).toBe('')
})

it("does not follow a link that was put in place of a chat's folder", async () => {
  expect(await isInChatsProject(CHAT, alpha)).toBe(true)
  rmSync(alpha, { recursive: true })
  symlinkSync(beta, alpha)
  expect(await isInChatsProject(CHAT, alpha)).toBe(false)
})
