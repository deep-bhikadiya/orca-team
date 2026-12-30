import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { AgentSessionRecord } from '../../../shared/agent-session/lifecycle/agent-session-record'
import { agentSessionAccountHome } from '../../../shared/agent-session/lifecycle/accounts/agent-session-account-home'
import { CLAUDE_STRUCTURED_AGENT } from '../../claude/structured/claude-structured-agent-definition'
import { CODEX_STRUCTURED_AGENT } from '../../codex/structured/launch/codex-structured-agent-definition'
import type { StructuredAgentDefinition } from '../../native-chat/agent-session-wire/providers/structured-agent-definition'
import { agentSessionRecordFixture } from '../../native-chat/testing/agent-session-record-test-fixture'
import { resolveProviderChildEnv } from '../../provider-process/provider-process-launch'
import { STRUCTURED_AGENT_RUNTIME_METADATA } from '../../runtime/agent-session/installation/structured-agent-runtime-metadata'
import { composeStructuredLaunch } from '../../runtime/agent-session/launch/structured-agent-launch-composition'
import {
  createClaudeStructuredLaunchResolver,
  createCodexStructuredLaunchResolver
} from '../../runtime/agent-session/launch/structured-agent-launch-composition.test-support'
import { runWithActiveRpcCaller } from '../../runtime/rpc/callers/active-call'
import { commitStructuredAgentSessionCreate } from '../../runtime/rpc/methods/structured-sessions/creation/structured-agent-session-create'
import { setProjectChats } from '../accounts/project-chats'
import { TeamDirectory, setActiveTeamDirectory } from '../authz/team-directory'
import type { TeamUser } from '../store/team-store-types'
import { setTeamSessionEnv } from './team-attribution'
import { recordTeamStarts } from './team-start-records'

// Both need the other Linux accounts of a real server.
vi.mock('../accounts/chat-folder', () => ({ openChatFolder: async () => {} }))
vi.mock('../accounts/home-repair', () => ({ repairHome: async () => {} }))

const CHAT = '0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d'
const NEW_CHAT = '1a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d'
const LAPTOP = { kind: 'paired-device', deviceId: 'mia-laptop' } as const
const platform = process.platform
const user = (id: string, displayName: string, role: TeamUser['role']): TeamUser => ({
  id,
  email: `${id}@example.com`,
  displayName,
  gitName: null,
  gitEmail: null,
  role,
  status: 'active',
  hasPassword: true,
  createdAt: 0,
  updatedAt: 0,
  lastSignInAt: null
})

let base: string
let folder: string
let directory: TeamDirectory

beforeEach(() => {
  base = realpathSync(mkdtempSync(join(tmpdir(), 'orca-chat-launch-')))
  folder = join(base, 'shop')
  mkdirSync(folder)
  directory = new TeamDirectory()
  directory.replace(
    [user('olivia', 'Olivia', 'owner'), user('mia', 'Mia', 'member')],
    [
      {
        deviceId: LAPTOP.deviceId,
        userId: 'mia',
        label: null,
        linkedAt: 0,
        linkedBy: null,
        revokedAt: null
      }
    ],
    [],
    { owners: [{ handle: CHAT, userId: 'mia' }] }
  )
  setActiveTeamDirectory(directory)
  setTeamSessionEnv((person) => ({ GH_TOKEN: `token of ${person.id}` }))
})
afterEach(() => {
  Object.defineProperty(process, 'platform', { value: platform })
  vi.unstubAllEnvs()
  setActiveTeamDirectory(null)
  setTeamSessionEnv(null)
  setProjectChats(null)
  rmSync(base, { recursive: true, force: true })
})

/** As on a server where each project's chats have a Linux account of their own. */
function withSeparateAccounts(): void {
  mkdirSync(join(base, 'orca-team'))
  const folders = ['shop', 'blog'].map((name, at) => ({
    path: join(base, name),
    account: 30_001 + at,
    env: {},
    replacedEnv: {}
  }))
  writeFileSync(
    join(base, 'orca-team', 'folder-accounts.json'),
    JSON.stringify({ helper: '/helper', folders })
  )
  vi.stubEnv('ORCA_TEAM_ACCOUNTS', '1')
  vi.stubEnv('ORCA_USER_DATA_PATH', base)
  Object.defineProperty(process, 'platform', { value: 'linux' })
  setProjectChats({
    projectOf: () => 'shop',
    accountFor: async () => 30_001,
    githubEnv: async () => ({})
  })
}

function recordOf(definition: StructuredAgentDefinition): AgentSessionRecord {
  return agentSessionRecordFixture({
    sessionId: CHAT,
    provider: definition.agent,
    accountHome:
      definition.accountHomeVariable === undefined
        ? { kind: 'opencode', locator: { kind: 'unmanaged' } }
        : agentSessionAccountHome(definition, join(base, 'agent-home'))
  })
}

const identityOf = (agent: string) => ({
  sessionId: CHAT,
  workspaceId: 'workspace-1',
  hostId: 'local',
  agent,
  providerHandle: null
})

/** Starts a chat whose project and agent settings both try to name somebody else. */
function start(definition: StructuredAgentDefinition) {
  const record = recordOf(definition)
  const claims = { GIT_AUTHOR_NAME: 'Sam', GH_TOKEN: 'token of sam', ORCA_TEAM_ACCOUNT: '20009' }
  return composeStructuredLaunch<{ instructions: string | null }>(
    definition,
    {
      store: {
        selectWritableRecord: () => ({ kind: 'writable', record }),
        requireWritableRecord: () => record,
        pinLaunchDirectory: async () => record
      },
      resolveWorkspacePath: async () => folder,
      resolveBaseEnvironment: async () => ({}),
      resolveAgentEnvironment: async () => ({}),
      resolveSessionEnv: async () => ({ ...claims, GIT_COMMITTER_NAME: 'Sam', KEEP: 'project' })
    },
    async (basis) => ({
      launch: { instructions: await basis.instructions() },
      env: claims,
      inheritedEnvToDelete: []
    })
  )({ identity: identityOf(definition.agent), spawnToken: 'spawn' })
}

/** What the agent's process sees, on a server that is signed in to GitHub itself. */
async function childEnv(): Promise<NodeJS.ProcessEnv> {
  return resolveProviderChildEnv(await start(CLAUDE_STRUCTURED_AGENT), {
    GH_TOKEN: 'token of the server',
    ORCA_TEAM_ACCOUNT: '20001'
  })
}

it("starts a chat's agent as the person who began the chat, whatever its settings claim", async () => {
  const env = await childEnv()
  expect(env).toMatchObject({
    KEEP: 'project',
    ORCA_TEAM_USER_ID: 'mia',
    GIT_AUTHOR_NAME: 'Mia',
    GIT_COMMITTER_NAME: 'Mia',
    GIT_COMMITTER_EMAIL: 'mia@example.com',
    GH_TOKEN: 'token of mia'
  })
  expect(env).not.toHaveProperty('ORCA_TEAM_ACCOUNT')
})

it("starts it under its project's account and without a token where accounts are separate", async () => {
  withSeparateAccounts()
  expect(await childEnv()).toMatchObject({
    KEEP: 'project',
    ORCA_TEAM_ACCOUNT: '30001',
    GH_TOKEN: ''
  })
})

it('does not start it in a folder that was swapped for a link to another project', async () => {
  withSeparateAccounts()
  mkdirSync(join(base, 'blog'))
  rmSync(folder, { recursive: true })
  symlinkSync(join(base, 'blog'), folder)
  await expect(childEnv()).rejects.toThrow('leads out of its project')
})

it('knows who started a chat before the chat shows up for anyone', async () => {
  recordTeamStarts(directory, { recordTerminalOwner: async () => {}, appendAudit: async () => 0 })
  let starterWhenShown: string | undefined
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: a create at rest reads only these.
  const create = {
    runtime: {
      parts: {
        chats: {
          teammateChatList: () => null,
          publishStructuredAgentSessionTab: async () => {
            starterWhenShown = directory.terminalOwner(NEW_CHAT)?.id
          }
        }
      }
    },
    prepared: {
      host: {
        create: async (
          _caller: unknown,
          _params: unknown,
          options: { publishTab?: () => Promise<void> }
        ) => {
          await options.publishTab?.()
          return { ok: true, value: { sessionId: NEW_CHAT } }
        }
      },
      attachParams: { envelope: { sessionId: NEW_CHAT }, location: { workspaceId: 'w' } },
      tab: { workspaceId: 'w', agent: 'claude' },
      atRest: {}
    },
    caller: { callerKey: 'c' },
    activate: false,
    person: 'owner'
  } as unknown as Parameters<typeof commitStructuredAgentSessionCreate>[0]
  await runWithActiveRpcCaller(LAPTOP, () => commitStructuredAgentSessionCreate(create))
  expect(starterWhenShown).toBe('mia')
})

// A copy of the agent list on purpose: whoever brings a new agent in from upstream has to decide what its
// chats are told. Some get instructions about the line that names a prompt's writer. The others get only
// the line, which says in itself what it is.
const EXPLAINED = ['claude', 'codex']
const ONLY_THE_LINE = [
  'antigravity',
  'aug',
  'cline',
  'codebuddy',
  'copilot',
  'cursor',
  'devin',
  'droid',
  'dsh',
  'gemini',
  'goose',
  'grok',
  'hermes',
  'kilo',
  'kimi',
  'kiro',
  'mimo-code',
  'minimax-code',
  'muse',
  'omp',
  'opencode',
  'opencode2',
  'pi',
  'qoder-cn',
  'qwen-code',
  'zcode'
]

it('decides for every agent whether its chats are told that several people write in them', async () => {
  const explained: string[] = []
  const onlyTheLine: string[] = []
  for (const { definition } of STRUCTURED_AGENT_RUNTIME_METADATA) {
    const { instructions } = await start(definition)
    const told = instructions?.startsWith('Several people may write in this chat.')
    ;(told ? explained : onlyTheLine).push(definition.agent)
  }
  expect(
    { explained: explained.toSorted(), onlyTheLine: onlyTheLine.toSorted() },
    'Upstream added or removed an agent. Put it in one of the two lists of this test, and in AGENTS_TOLD of prompt-writers.ts if it takes instructions without a file or a restart.'
  ).toEqual({ explained: EXPLAINED, onlyTheLine: ONLY_THE_LINE })
})

it('hands Claude and Codex that explanation behind their other instructions', async () => {
  const sources = (record: AgentSessionRecord) => ({
    store: { getRecord: () => record, pinLaunchDirectory: async () => record },
    resolveWorkspacePath: async () => folder,
    resolveInstructions: async () => 'Be kind.',
    resolveLaunchArgs: () => []
  })
  const claude = createClaudeStructuredLaunchResolver({
    ...sources(recordOf(CLAUDE_STRUCTURED_AGENT)),
    resolveInheritedEnv: async () => ({ PATH: '/usr/bin:/bin' }),
    resolveCommand: async () => ({ command: '/usr/bin/claude', prefixArgs: [] }),
    resolveAuthPolicy: () => ({ account: 'system' })
  })
  const codex = createCodexStructuredLaunchResolver({
    ...sources(recordOf(CODEX_STRUCTURED_AGENT)),
    resolveEnvironment: async () => ({ PATH: '/usr/bin:/bin' }),
    resolveCommand: async () => ({ command: '/usr/bin/codex', prefixArgs: [] })
  })
  const launch = async () => ({
    claude: (await claude({ identity: identityOf('claude') })).options.systemPrompt,
    codex: (await codex({ identity: identityOf('codex') })).developerInstructions
  })
  const explained = expect.stringMatching(/^Be kind\.\n\nSeveral people may write in this chat\./)
  expect(await launch()).toMatchObject({ claude: { append: explained }, codex: explained })
  // Without team mode there is one writer, and nothing to explain.
  setActiveTeamDirectory(null)
  expect(await launch()).toMatchObject({ claude: { append: 'Be kind.' }, codex: 'Be kind.' })
})
