// What a made-up team server says about itself: enough for each Settings page to show its controls.
import type { LinearConnectionStatus } from '../../../../../shared/linear/workspace-types'
import { getDefaultSettings } from '../../../../../shared/orca-profiles/constants'
import type { BundledSkillPlan } from '../../../../../shared/skills/bundled/bundled-skill-plan'
import { projectHostOwnedSettings } from '../../../../../shared/settings/host-owned-settings'

const never = { later: true, on: [], off: [] }
const antigravity = {
  accounts: [],
  activeAccountId: null,
  selectedAccountId: null,
  currentAccount: null,
  agyInstalled: false
}
const account = { email: 'team@example.com', createdAt: 1, updatedAt: 1, lastAuthenticatedAt: 1 }
const host = { runtime: 'host', wslDistro: null }
const onServer = { host: 'codex-1', wsl: {} }
const linear = {
  id: 'acme',
  organizationId: 'acme',
  organizationName: 'Acme',
  organizationUrlKey: 'acme',
  displayName: 'Olivia',
  email: 'olivia@example.com'
}
const jira = {
  id: 'acme',
  siteUrl: 'https://team.example.com',
  displayName: 'Olivia',
  email: 'olivia@example.com',
  accountId: 'olivia'
}
const mcpServer = {
  detail: 'https://mcp.example.com/mcp',
  transport: 'http',
  remote: true,
  agentsOff: [],
  workspaces: never,
  sharedProcess: false
}

const skillToInstall: BundledSkillPlan = {
  scope: 'global',
  homeDirectory: '/srv/orca',
  planDigest: 'plan',
  skills: [
    {
      name: 'orca-cli',
      digest: 'skill',
      ops: [
        {
          kind: 'write',
          path: '/srv/orca/.claude/skills/orca-cli',
          role: 'shared',
          agents: ['claude'],
          observed: { kind: 'absent' },
          content: 'files',
          cleanup: []
        }
      ]
    }
  ]
}

const accounts = {
  claude: {
    accounts: [
      { ...account, id: 'claude-1', authMethod: 'subscription-oauth', managedAuthRuntime: 'host' }
    ],
    activeAccountId: 'claude-1'
  },
  codex: {
    accounts: [{ ...account, id: 'codex-1' }],
    activeAccountId: 'codex-1',
    activeAccountIdsByRuntime: onServer
  },
  rateLimits: {
    claude: null,
    codex: null,
    claudeTarget: host,
    codexTarget: host,
    inactiveClaudeAccounts: [],
    inactiveCodexAccounts: []
  }
}

const linearStatus: LinearConnectionStatus = {
  connected: true,
  viewer: linear,
  workspaces: [linear]
}

export const APP_SETTINGS = { ...getDefaultSettings('/home/mia'), skillsPageAvailable: true }
const SERVER_SETTINGS = {
  ...APP_SETTINGS,
  ...projectHostOwnedSettings({ ...APP_SETTINGS }),
  artifactSharingBlockedByTeam: false,
  chatNaming: { recipe: { commandInputTemplate: '{basePrompt}' }, customAgentCommand: '' },
  hostNotifications: {
    enabled: true,
    agentTaskComplete: true,
    agentNeedsInput: true,
    terminalBell: false
  }
}

export const MIAS_MCP_SERVER = 'mias'

export const SERVER_ANSWERS: Record<string, unknown> = {
  'accounts.list': accounts,
  'accounts.subscribe': { type: 'snapshot', snapshot: accounts },
  'team.providerKeys': { claude: null, codex: null },
  'team.agentLimits.get': { limits: { claude: { efforts: ['high'] } } },
  'team.agentLimits.set': { limits: {} },
  'accounts.antigravityList': antigravity,
  'accounts.listData': {
    opencode: { profiles: [], activeAccountId: null },
    devin: { profiles: [], activeAccountId: null }
  },
  'settings.get': { settings: SERVER_SETTINGS },
  'settings.update': { settings: SERVER_SETTINGS },
  'aiVault.searchStatus': { enabled: false },
  'bots.list': { bots: [], threadReplies: true },
  'bots.composio.key': { key: 'none', hint: null },
  'bots.linear.state': {
    ok: true,
    value: {
      installUrl: 'https://team.example.com',
      workspaces: [
        {
          workspaceId: 'acme',
          name: 'Acme',
          urlKey: 'acme',
          installed: true,
          userId: 'olivia',
          userName: 'Olivia',
          defaultBotId: null
        }
      ]
    }
  },
  'bots.github.state': {
    ok: true,
    value: {
      accounts: [{ userId: '1', login: 'olivia', defaultBotId: null, installations: [] }],
      account: null,
      defaultBotId: null,
      installations: [],
      installUrl: 'https://team.example.com'
    }
  },
  'google.status': {
    client: { projectId: 'acme', clientId: 'acme' },
    accounts: [{ email: 'team@example.com', status: 'connected', services: [], connectedAt: 1 }],
    bots: [],
    defaultAccount: null
  },
  'orcaAccount.status': { state: 'signed-in', email: 'team@example.com', storage: 'file' },
  'pairedServerAsks.servers': {
    servers: [
      {
        environmentId: 'other',
        serverName: 'Other server',
        serverKey: null,
        platform: 'linux',
        supported: true,
        access: 'dismissed'
      }
    ]
  },
  'preflight.check': {
    git: { installed: true },
    gh: { installed: true, authenticated: true },
    glab: { installed: false, authenticated: false },
    bitbucket: { configured: true, authenticated: true, account: 'olivia' },
    azureDevOps: { configured: false, authenticated: false },
    gitea: { configured: false, authenticated: false }
  },
  'bitbucket.status': { configured: true, source: 'stored', account: 'olivia' },
  'linear.status': linearStatus,
  'jira.status': {
    connected: true,
    viewer: { accountId: 'olivia', displayName: 'Olivia', email: 'olivia@example.com' },
    sites: [jira],
    supportsScopedTokens: true
  },
  'mcpServers.list': {
    servers: [
      { ...mcpServer, id: 'everyones', name: 'everyones' },
      {
        ...mcpServer,
        id: MIAS_MCP_SERVER,
        name: MIAS_MCP_SERVER,
        workspaces: { later: false, on: ['website', 'api'], off: [] },
        memberMayChange: true
      }
    ],
    agentFiles: { grok: false, cursor: false, droid: false, antigravity: false }
  },
  'mcpServers.discover': {
    servers: [
      {
        key: 'found',
        name: 'found',
        detail: 'https://found.example.com/mcp',
        transport: 'http',
        agents: ['claude'],
        removesFrom: ['claude'],
        files: [],
        projectNames: [],
        movable: true
      }
    ]
  },
  'mcpServers.problems': { problems: {} },
  'settings.getAgentLaunch': {
    settings: {
      defaultTuiAgent: 'claude',
      disabledTuiAgents: [],
      agentCmdOverrides: {},
      agentDefaultArgs: {},
      environmentNames: {},
      permissionMode: 'manual'
    }
  },
  'agentCliUpdate.check': {
    updates: [
      {
        agent: 'claude',
        installedVersion: '1.0.0',
        latestVersion: '2.0.0',
        command: 'claude update',
        runnable: true
      }
    ]
  },
  'skills.discover': { skills: [], sources: [], scannedAt: 1 },
  'skills.planBundledOrca': skillToInstall,
  'repo.hooksCheck': {
    status: 'ok',
    hasHooks: true,
    hooks: { scripts: { setup: 'make setup' } },
    mayNeedUpdate: false
  },
  'ui.get': {
    ui: { trustedOrcaHooks: { website: { setup: { contentHash: 'hash', approvedAt: 1 } } } }
  },
  'preflight.detectAgents': ['claude'],
  'settings.getTerminalQuickCommands': {
    terminalQuickCommands: [
      {
        id: 'q',
        label: 'Tests',
        command: 'make test',
        action: 'terminal-command',
        appendEnter: true,
        scope: { type: 'global' }
      }
    ]
  },
  'terminalDaemon.limit': {
    maxTerminals: 100,
    systemPtyLimit: null,
    source: 'saved',
    editable: true,
    daemonNonce: 'n'
  },
  'workspaceCleanup.report': { runs: [], running: false, nextRunAt: null },
  'workspaceCleanup.preview': { evaluatedAt: 0, rows: [] }
}
