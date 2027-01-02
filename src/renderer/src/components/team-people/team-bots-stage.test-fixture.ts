// Orca Team: a team server with bots of three people, for the fixtures here.
import { makeFolderWorkspace } from '@/store/folder-workspaces/folder-workspace.test-fixture'
import { publishBots, setBotHostListing, stampBotHost } from '@/lib/bot-catalog-snapshot'
import { publishBotGroups } from '@/lib/bot-group-catalog-snapshot'
import { openBotConnectorPage } from '@/lib/bots/settings/bot-connector-page'
import { createCompatibleRuntimeStatusResponse } from '@/runtime/rpc/testing/runtime-compatibility-test-fixture'
import { noteTeamMemberHost } from '@/runtime/team/team-admins-only'
import type { Bot } from '#shared/bot-types'
import type { BotGroup } from '#shared/bots/groups/bot-group'
import type { ExecutionHostId } from '#shared/execution-host/execution-host'
import { ORCA_ACCOUNT_APPROVE_IN_BROWSER_RUNTIME_CAPABILITY } from '#shared/orca-account-runtime-capabilities'
import { getDefaultSettings } from '#shared/orca-profiles/constants'
import type { PublicKnownRuntimeEnvironment } from '#shared/remote-runtime/host-catalog/runtime-environments'
import type { TeamBotOwner } from '#shared/team/team-bots'
import { stubBots } from '../../component-fixtures/fixture-bots'

export const TEAM: ExecutionHostId = 'runtime:team'

const you: TeamBotOwner = { id: 'u-you', displayName: 'Dana Ross', isYou: true, status: 'active' }
const sam: TeamBotOwner = { id: 'u-sam', displayName: 'Sam', isYou: false, status: 'active' }
const mia: TeamBotOwner = {
  id: 'u-mia',
  displayName: 'Mia Chen',
  isYou: false,
  status: 'suspended'
}

function bot(id: string, name: string, teamOwner: TeamBotOwner, fields: Partial<Bot> = {}): Bot {
  const listed = {
    id,
    name,
    hostId: 'local' as const,
    folder: id,
    folderWorkspaceId: `fw-${id}`,
    agent: 'claude' as const,
    avatar: null,
    paused: false,
    notifications: { needsPermission: true, taskComplete: true, couldNotFinish: true },
    members: [],
    slack: null,
    linear: null,
    github: null,
    chatSessionId: null,
    createdAt: 1,
    updatedAt: 1,
    ...fields,
    teamOwner
  }
  return stampBotHost(TEAM, listed)
}

export const release = bot('release', 'Release manager', you)
export const triage = bot('triage', 'Triage bot', sam)
export const digest = bot('digest', 'Weekly digest and launch posts', mia)
export const bots = [release, triage, digest]

export const crew = {
  id: 'g-crew',
  name: 'Night shift',
  hostId: 'local' as const,
  revision: 1,
  folder: 'group-crew',
  folderWorkspaceId: 'fw-crew',
  createdAt: 1,
  replyMode: { kind: 'mentions' as const },
  members: [
    { botId: triage.id, sessionId: 's-1' },
    { botId: digest.id, sessionId: 's-2' }
  ],
  teamOwner: sam
} satisfies BotGroup & { teamOwner: TeamBotOwner }

export const team: PublicKnownRuntimeEnvironment = {
  id: 'team',
  name: 'Team server',
  createdAt: 1,
  updatedAt: 1,
  lastUsedAt: null,
  runtimeId: null,
  endpoints: [],
  preferredEndpointId: 'team'
}

const compatible = createCompatibleRuntimeStatusResponse('team').result
const teamStatus = {
  ...compatible,
  capabilities: [
    ...(compatible.capabilities ?? []),
    ORCA_ACCOUNT_APPROVE_IN_BROWSER_RUNTIME_CAPABILITY
  ]
}

export const home = (owner: { folderWorkspaceId: string; name: string }) =>
  makeFolderWorkspace({
    id: owner.folderWorkspaceId,
    name: owner.name,
    folderPath: `/srv/bots/${owner.folderWorkspaceId}`,
    executionHostId: TEAM
  })

export const store = {
  settings: getDefaultSettings('/Users/test'),
  runtimeEnvironments: [team],
  runtimeStatusByEnvironmentId: new Map([['team', { status: teamStatus, checkedAt: 1 }]]),
  folderWorkspaces: [...bots, crew].map(home)
}

const forbidden = { ok: false, error: { code: 'forbidden', message: 'Your role cannot do this.' } }

/** The team server's answers; this computer has no bots of its own. */
export function stub(isMember: boolean, own = release, more: Record<string, unknown> = {}): void {
  // The server lists only their own to a member.
  const listed = isMember ? [own] : bots
  stubBots([], undefined, {
    results: {
      'status.get': createCompatibleRuntimeStatusResponse('mac').result,
      'pairedServerAsks.servers': { servers: [] }
    }
  })
  const answers: Record<string, unknown> = {
    'status.get': teamStatus,
    'bots.list': { bots: listed },
    'bots.groups.list': { groups: [crew] },
    'bots.upNext.unseen': { unseen: {} },
    'bots.chatTree': { chats: [], workspaceChats: {} },
    'bots.tools.list': {
      agent: 'claude',
      own: [{ name: 'sentry', detail: 'https://mcp.sentry.dev/mcp', remote: true }],
      inherited: [],
      hostMcpServers: false
    },
    'bots.tools.problems': { problems: {} },
    'pairedServerAsks.servers': { servers: [] },
    'pairedServerAsks.list': { cards: [] },
    'bots.activity': {
      activity: {
        workers: [],
        inProgress: [],
        completed: [],
        automations: [],
        waits: [],
        upNext: { state: { running: false, seenAt: 0, lastLookedAt: 1 }, items: [] }
      }
    },
    'bots.tools.context': { folder: '/srv/bots/triage', platform: 'linux', agent: 'claude' },
    'bots.agentChoices': { agents: [], offer: null },
    'settings.get': { settings: store.settings },
    ...(isMember
      ? {}
      : {
          'bots.composio.key': { key: 'none', hint: null },
          'bots.share.status': { status: 'ok', value: [] }
        }),
    ...more
  }
  Reflect.set(window.api, 'runtimeEnvironments', {
    ...window.api.runtimeEnvironments,
    call: async ({ method }: { method: string }) =>
      method in answers ? { ok: true, result: answers[method] } : forbidden
  })
  setBotHostListing({
    hosts: [
      { hostId: 'local', state: 'live' },
      { hostId: TEAM, state: 'live' }
    ],
    updateNeeded: []
  })
  publishBots(listed, undefined, TEAM)
  publishBotGroups([crew], TEAM)
  noteTeamMemberHost({ kind: 'environment', environmentId: 'team' }, isMember)
  noteTeamMemberHost({ kind: 'local' }, false)
  openBotConnectorPage(null)
}
