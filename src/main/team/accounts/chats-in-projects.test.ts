// With separate accounts, the agents that Orca runs itself work under their project's Linux account: chats,
// and one-off questions to an agent. These go through upstream's own launch code, up to the program it starts.
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type * as ProcessHost from '@orca/process-host'
import type { ProcessSpec } from '@orca/process-host/process-spec'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { agentSessionAccountHome } from '../../../shared/agent-session/lifecycle/accounts/agent-session-account-home'
import { CLAUDE_STRUCTURED_AGENT } from '../../claude/structured/claude-structured-agent-definition'
import { agentSessionRecordFixture } from '../../native-chat/testing/agent-session-record-test-fixture'
import { probeOpenCodeLaunchModelContext } from '../../opencode/model-launch/opencode-launch-model-context'
import { spawnManagedProviderProcess } from '../../provider-process/managed-provider-process'
import type { ProviderProcessLaunch } from '../../provider-process/provider-process-launch'
import { composeStructuredLaunch } from '../../runtime/agent-session/launch/structured-agent-launch-composition'
import { spawnSourceControlAgent } from '../../text-generation/execution/source-control-agent-launch'
import { setTeamSessionEnv } from '../attribution/team-attribution'
import { TeamDirectory, setActiveTeamDirectory } from '../authz/team-directory'
import type { TeamUser } from '../store/team-store-types'
import { setProjectChats } from './project-chats'
import { setProviderLaunchAccount } from './provider-account'
import { providerLaunchForPerson } from './provider-launch'

const { started } = vi.hoisted(() => ({ started: new Array<ProcessSpec>() }))
// The program that changes accounts is only on a real server, so nothing starts here.
vi.mock('@orca/process-host', async (original) => ({
  ...(await original<typeof ProcessHost>()),
  spawnProcess: (spec: ProcessSpec) => {
    started.push(spec)
    throw new Error('stops here')
  }
}))
// Both need the other Linux accounts of a real server.
vi.mock('./chat-folder', () => ({ openChatFolder: async () => {} }))
vi.mock('./home-repair', () => ({ repairHome: async () => {} }))

const CHAT = '0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d'
const base = realpathSync(mkdtempSync(join(tmpdir(), 'orca-chats-in-projects-')))
const shop = join(base, 'shop')
const platform = process.platform
const mia: TeamUser = {
  id: 'mia',
  email: 'mia@example.com',
  displayName: 'Mia',
  gitName: null,
  gitEmail: null,
  role: 'member',
  status: 'active',
  hasPassword: true,
  createdAt: 0,
  updatedAt: 0,
  lastSignInAt: null
}

beforeEach(() => {
  started.length = 0
  mkdirSync(join(base, 'orca-team'), { recursive: true })
  mkdirSync(shop)
  const folders = [{ path: shop, account: 30_001, env: {}, replacedEnv: {} }]
  writeFileSync(
    join(base, 'orca-team', 'folder-accounts.json'),
    JSON.stringify({ helper: '/helper', folders })
  )
  vi.stubEnv('ORCA_TEAM_ACCOUNTS', '1')
  vi.stubEnv('ORCA_USER_DATA_PATH', base)
  // The server's own sign-in, which no agent may get.
  vi.stubEnv('GH_TOKEN', 'token of the server')
  Object.defineProperty(process, 'platform', { value: 'linux' })
  const directory = new TeamDirectory()
  directory.replace([mia], [], [], { owners: [{ handle: CHAT, userId: 'mia' }] })
  setActiveTeamDirectory(directory)
  setTeamSessionEnv(() => ({ GH_TOKEN: 'token of mia', ORCA_TEAM_ACCOUNT: '20002' }))
  setProjectChats({
    projectOf: () => 'shop',
    accountFor: async () => 30_001,
    githubEnv: async () => ({})
  })
  setProviderLaunchAccount(providerLaunchForPerson)
})
afterEach(() => {
  setProviderLaunchAccount(null)
  setProjectChats(null)
  setTeamSessionEnv(null)
  setActiveTeamDirectory(null)
  Object.defineProperty(process, 'platform', { value: platform })
  vi.unstubAllEnvs()
  rmSync(base, { recursive: true, force: true })
})

/** A chat that Mia began, in a project whose own settings name another account. */
async function startChat(): Promise<void> {
  const record = agentSessionRecordFixture({
    sessionId: CHAT,
    accountHome: agentSessionAccountHome(CLAUDE_STRUCTURED_AGENT, join(base, 'claude'))
  })
  const launch = await composeStructuredLaunch<ProviderProcessLaunch>(
    CLAUDE_STRUCTURED_AGENT,
    {
      store: {
        selectWritableRecord: () => ({ kind: 'writable', record }),
        requireWritableRecord: () => record,
        pinLaunchDirectory: async () => record
      },
      resolveWorkspacePath: async () => shop,
      resolveBaseEnvironment: async () => ({}),
      resolveAgentEnvironment: async () => ({}),
      resolveSessionEnv: async () => ({ ORCA_TEAM_ACCOUNT: '20001' })
    },
    async () => ({
      launch: { command: '/usr/bin/agent', args: ['--chat'] },
      env: {},
      inheritedEnvToDelete: []
    })
  )({
    identity: {
      sessionId: CHAT,
      workspaceId: record.location.workspaceId,
      hostId: record.location.executionHostId,
      agent: 'claude',
      providerHandle: null
    },
    spawnToken: 'spawn'
  })
  spawnManagedProviderProcess(launch, { site: 'chat' })
}

const AGENTS: [string, () => Promise<unknown>][] = [
  ['a chat', startChat],
  [
    'a commit message',
    async () =>
      spawnSourceControlAgent({
        binary: '/usr/bin/agent',
        args: ['--chat'],
        cwd: shop,
        stdinMode: 'ignore',
        useCwdForNative: true
      })
  ],
  [
    'a look at its models',
    () =>
      probeOpenCodeLaunchModelContext({ executable: '/usr/bin/agent', cwd: shop, env: process.env })
  ]
]

it.each(AGENTS)(
  "starts the agent for %s under the project's account, without anyone's token",
  async (_what, start) => {
    await expect(start()).rejects.toThrow('stops here')
    expect(started).toHaveLength(1)
    const [{ args = [], env }] = started
    const own = args.slice(args.indexOf('--') + 1)
    expect(own.slice(0, 4)).toEqual([
      '/usr/local/lib/orca-team/orca-as',
      '30001',
      '--',
      '/usr/bin/agent'
    ])
    expect(env).toMatchObject({ HOME: '/home/orca/people/30001/home', GH_TOKEN: '' })
    expect(JSON.stringify(started)).not.toContain('token of')
  }
)

it('starts no chat while the server does not know its people yet', async () => {
  setProviderLaunchAccount(null)
  await expect(startChat()).rejects.toThrow('does not know whose account to use')
  expect(started).toEqual([])
})
