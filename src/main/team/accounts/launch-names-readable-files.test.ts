import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { setAppEnvironment } from '../../../shared/app-lifecycle/app-environment'
import { COMMIT_MESSAGE_AGENT_SPECS } from '../../../shared/source-control/ai/generation/commit-message-agent-spec'
import { MUSE_MSP_AGENT } from '../../muse/muse-msp-agent-definition'
import { museMspLaunchPart, type MuseMspResolvedLaunch } from '../../muse/msp/msp-launch'
import { createNativeChatVisualsDelivery } from '../../native-chat/conversation-files/native-chat-visuals-delivery'
import { agentSessionRecordFixture } from '../../native-chat/testing/agent-session-record-test-fixture'
import {
  STRUCTURED_AGENT_RUNTIME_CATALOG,
  type StructuredAgentRuntimeCatalogEntry
} from '../../runtime/agent-session/installation/structured-agent-runtime-metadata'
import { composeStructuredLaunch } from '../../runtime/agent-session/launch/structured-agent-launch-composition'
import {
  createAcpStructuredLaunchResolver,
  createClaudeStructuredLaunchResolver,
  createCodexStructuredLaunchResolver,
  createPiRpcLaunchResolver
} from '../../runtime/agent-session/launch/structured-agent-launch-composition.test-support'
import { generateCommitMessageFromContext } from '../../text-generation/commit-message-text-generation'
import { ZCODE_STRUCTURED_AGENT } from '../../zcode/structured/launch/zcode-structured-agent-definition'
import {
  zcodeStructuredLaunchPart,
  type ZcodeStructuredResolvedLaunch
} from '../../zcode/structured/launch/zcode-structured-launch-resolution'
import type * as OwnershipJournal from '../../provider-process/provider-ownership-journal'
import { TeamDirectory, setActiveTeamDirectory } from '../authz/team-directory'
import type * as AccountLaunch from './account-launch'
import { GIVEN_FILES } from './account-launch'
import { setProjectChats } from './project-chats'
import { providerLaunchForPerson } from './provider-launch'

// Both need the other Linux accounts of a real server.
vi.mock('./chat-folder', () => ({ openChatFolder: async () => {} }))
vi.mock('./home-repair', () => ({ repairHome: async () => {} }))
// On Linux a small program of Orca's own starts the agents, which no build has made here.
vi.mock('../../provider-process/provider-ownership-journal', async (original) => ({
  ...(await original<typeof OwnershipJournal>()),
  providerOwnershipBootId: () => null
}))
// The real rules, in a temporary folder that stands for /home/orca: that one can't be made here.
const disk = vi.hoisted(() => ({ home: '' }))
const here = vi.hoisted(() => (path: string) => path.replace(/^\/home\/orca/, disk.home))
vi.mock('./account-launch', async (original) => {
  const real = await original<typeof AccountLaunch>()
  return {
    ...real,
    chatFilesRoot: (own: string) => here(real.chatFilesRoot(own)),
    givenFiles: (kind: keyof typeof GIVEN_FILES, own: string) => {
      const given = real.givenFiles(kind, own)
      return { ...given, folder: here(given.folder) }
    }
  }
})

const platform = process.platform
const CHAT = '0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d'
const HOME = '/home/orca'
const IN_HOME = /\/home\/orca(?!\/people\/)/
/** What Orca keeps of a launch for itself, such as where the sign-in is: the agent has that in its environment. */
const ORCAS_OWN = {
  spec: undefined,
  dataDirectory: undefined,
  accountHome: undefined,
  launchAccount: undefined,
  codexHome: undefined,
  claudeConfigDir: undefined,
  accountRecipe: undefined
}
const logger = { info: () => {}, warn: () => {}, error: () => {} }
let data: string
let serverHome: string
let project: string

beforeEach(() => {
  disk.home = realpathSync(mkdtempSync(join(tmpdir(), 'orca-launch-names-')))
  data = join(disk.home, 'data')
  serverHome = join(disk.home, 'server-home')
  project = join(disk.home, 'shop')
  mkdirSync(join(data, 'orca-team'), { recursive: true })
  mkdirSync(join(disk.home, 'app', 'visuals', 'skills'), { recursive: true })
  mkdirSync(project)
  // The server makes this one as it starts.
  mkdirSync(here(GIVEN_FILES.launches), { recursive: true })
  const helper = join(disk.home, 'helper')
  // Stands in for orca-as: starts the program without changing the account.
  writeFileSync(helper, '#!/bin/sh\nshift 2\nexec "$@"\n', { mode: 0o755 })
  const folders = [{ path: project, account: 30_001, env: {}, replacedEnv: {} }]
  writeFileSync(
    join(data, 'orca-team', 'folder-accounts.json'),
    JSON.stringify({ helper, folders })
  )
  setAppEnvironment({
    getPath: () => data,
    getAppPath: () => join(disk.home, 'app'),
    getVersion: () => '0.0.0',
    isPackaged: () => true,
    onWillQuit: () => {},
    exit: () => {},
    getAppMetrics: () => []
  })
  vi.stubEnv('HOME', serverHome)
  vi.stubEnv('XDG_CONFIG_HOME', undefined)
  vi.stubEnv('ORCA_TEAM_ACCOUNTS', '1')
  vi.stubEnv('ORCA_USER_DATA_PATH', data)
  vi.stubEnv('ORCA_CHILD_PROCESS_WORKER_DISABLED', '1')
  Object.defineProperty(process, 'platform', { value: 'linux' })
  const directory = new TeamDirectory()
  directory.replace([], [], [])
  setActiveTeamDirectory(directory)
  setProjectChats({
    projectOf: () => 'shop',
    accountFor: async () => 30_001,
    githubEnv: async () => ({})
  })
})
afterEach(() => {
  Object.defineProperty(process, 'platform', { value: platform })
  vi.unstubAllEnvs()
  setActiveTeamDirectory(null)
  setProjectChats(null)
  rmSync(disk.home, { recursive: true, force: true })
})

/** A chat of this agent as it starts, with standing instructions and visuals. */
async function startChat(entry: StructuredAgentRuntimeCatalogEntry) {
  const { definition } = entry.metadata
  const environment = { HOME, PATH: `${HOME}/.local/bin:/usr/bin:/bin` }
  const accountHome = await entry.metadata.resolveAccountHome(
    { launchEnv: environment, location: null, purpose: 'read', workspacePath: null },
    {
      getClaudeConfigDirectory: () => `${HOME}/.claude`,
      prepareCodexLaunchHome: async () => `${HOME}/.codex`,
      readCodexLaunchHome: async () => `${HOME}/.codex`,
      stateDirectory: data,
      hostLaunchEnvironment: async () => environment,
      launchArgs: () => [],
      hostSettings: () => ({}),
      workspaceTrustSettings: () => null,
      workspaceTrustRepoDecision: () => undefined
    }
  )
  const record = agentSessionRecordFixture({
    sessionId: CHAT,
    provider: definition.agent,
    accountHome
  })
  const skill = {
    skillsRoot: join(disk.home, 'app', 'visuals', 'skills'),
    pluginDir: join(disk.home, 'app', 'visuals')
  }
  const shared = {
    store: { getRecord: () => record, pinLaunchDirectory: async () => record },
    resolveWorkspacePath: async () => project,
    resolveInstructions: async () => 'Be brief.',
    prepareVisuals: createNativeChatVisualsDelivery({
      stateDirectory: data,
      resolveSkill: async () => skill,
      logger
    }),
    dataDirectory: data,
    // Newer than any agent asks for.
    probeVersion: async () => ({ version: '99999.0.0' })
  }
  const resolveEnvironment = async () => environment
  const program = (name: string) => ({ command: `/usr/bin/${name}`, prefixArgs: [] })
  const identity = {
    sessionId: CHAT,
    workspaceId: 'workspace-1',
    hostId: 'local',
    agent: definition.agent,
    providerHandle: null
  }
  const spawnToken = 'spawn'
  // Upstream has no ready-made launch for tests of these two.
  const sources = {
    ...shared,
    store: {
      ...shared.store,
      selectWritableRecord: () => ({ kind: 'writable' as const, record }),
      requireWritableRecord: () => record
    },
    resolveBaseEnvironment: resolveEnvironment,
    resolveAgentEnvironment: resolveEnvironment,
    resolveCommandSettings: () => ({
      // Has to be a program that is there.
      agentCmdOverrides: { [definition.agent]: join(disk.home, 'helper') }
    })
  }
  switch (entry.kind) {
    case 'claude':
      return createClaudeStructuredLaunchResolver({
        ...shared,
        resolveInheritedEnv: resolveEnvironment,
        resolveLaunchArgs: () => [],
        resolveCommand: async () => program('claude'),
        resolveAuthPolicy: () => ({ account: 'system' })
      })({ identity, spawnToken })
    case 'codex':
      return createCodexStructuredLaunchResolver({
        ...shared,
        resolveEnvironment,
        resolveLaunchArgs: () => [],
        resolveCommand: () => program('codex')
      })({ identity, spawnToken })
    case 'muse':
      return composeStructuredLaunch<MuseMspResolvedLaunch>(
        MUSE_MSP_AGENT,
        sources,
        museMspLaunchPart({ probeVersion: shared.probeVersion })
      )({ identity, spawnToken })
    case 'zcode':
      return composeStructuredLaunch<ZcodeStructuredResolvedLaunch>(
        ZCODE_STRUCTURED_AGENT,
        sources,
        zcodeStructuredLaunchPart()
      )({ identity, spawnToken })
    case 'pi':
      return createPiRpcLaunchResolver({
        ...shared,
        resolveEnvironment,
        resolveCommand: (name) => `/usr/bin/${name}`
      })(identity, spawnToken)
    case 'acp':
      return createAcpStructuredLaunchResolver(entry.spec, {
        ...shared,
        resolveEnvironment,
        savedSession: { hasProviderTurn: async () => false, hasRecordedItem: async () => false },
        inheritedEnv: {},
        resolveCommand: (name) => `/usr/bin/${name}`
      })({ identity, spawnToken })
  }
}
type Started = Awaited<ReturnType<typeof startChat>>

/** Whether the launch tells the agent of a file that only the server itself can open. */
function namesClosedFile(launch: Started): boolean {
  const { cwd, env, envToDelete, ...told } = launch
  const command = 'command' in told ? told.command : told.pathToClaudeCodeExecutable
  const args = 'args' in told ? [...told.args] : []
  const own = providerLaunchForPerson({ command, args, cwd, env, envToDelete }, {})
  // The rest can reach the agent once it runs.
  const later = { ...told, args: undefined, ...ORCAS_OWN }
  const all = JSON.stringify([own.args, own.env, later])
  return [`${data}/`, serverHome].some((closed) => all.includes(closed)) || IN_HOME.test(all)
}

/** Agents that Orca Team has not set up for separate accounts yet: their chats need files or settings of the
 *  server's own. A list by hand on purpose: it fails when upstream adds such an agent, or gives one a file
 *  in a new place, and then somebody has to look. Claude and Codex must never be in it. */
const NOT_SET_UP_YET = [
  'aug',
  'cline',
  'copilot',
  'cursor',
  'devin',
  'droid',
  'dsh',
  'gemini',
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

it.skipIf(platform === 'win32')(
  "names no file in a chat's launch that its project's account can't open",
  async () => {
    const naming: string[] = []
    for (const entry of STRUCTURED_AGENT_RUNTIME_CATALOG) {
      if (namesClosedFile(await startChat(entry))) {
        naming.push(entry.metadata.definition.agent)
      }
    }
    expect(naming.sort()).toEqual(NOT_SET_UP_YET)
  }
)

it.skipIf(platform === 'win32')(
  "writes a commit message with files that the project's account can open",
  async () => {
    const seen = join(disk.home, 'seen')
    const agent = join(disk.home, 'agent')
    // Stands in for every agent: notes for each file it is given whether other accounts can open it.
    const script = `#!/bin/sh
for arg; do
  file="\${arg#@}"
  [ -f "$file" ] || continue
  answer=open
  [ -n "$(find "$file" -perm -004)" ] || answer=closed
  folder=$(dirname "$file")
  while [ "$folder" != '${disk.home}' ] && [ "$folder" != / ]; do
    [ -n "$(find "$folder" -prune -perm -001)" ] || answer=closed
    folder=$(dirname "$folder")
  done
  echo "$answer" >>'${seen}'
done
cat >/dev/null
echo 'Add notes'
`
    writeFileSync(agent, script, { mode: 0o755 })
    const given: string[] = []
    const agents = Object.values(COMMIT_MESSAGE_AGENT_SPECS).filter((spec) => spec !== undefined)
    for (const { id, defaultModelId } of agents) {
      writeFileSync(seen, '')
      await generateCommitMessageFromContext(
        { branch: 'main', stagedSummary: 'M notes.txt', stagedPatch: '+hello' },
        { agentId: id, model: defaultModelId, agentCommandOverride: agent },
        { kind: 'local', cwd: project }
      )
      const answers = readFileSync(seen, 'utf8').split('\n').filter(Boolean)
      given.push(...answers.map((answer) => `${id}: ${answer}`))
    }
    expect(given).toContain('omp: open')
    expect(given.filter((file) => !file.endsWith(': open'))).toEqual([])
  }
)
