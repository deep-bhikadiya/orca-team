// Orca Team: a small team server, asked by its owner mia. sam has one project, ben has none.
import { mockAgentModels, refusedAgentLimit } from './mock-server-team-agent-limits'
import type { RpcRequest, RpcRespond, RpcResponse } from './mock-server-rpc-handlers'
import type { TeamRole } from '../../src/shared/team/team-records'
import type { TeamAgentLimit, TeamAgentLimits } from '../../src/shared/team/agent-limits'
import { TEAM_ROLE_CHOICES } from '../../src/shared/team/team-role-permissions'

type Success = (id: string, result: unknown) => RpcResponse
type ErrorResponse = (id: string, code: string, message: string) => RpcResponse

const HOUR = 60 * 60_000
const ONE_PIXEL =
  '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA='
const people: { id: string; displayName: string; role: TeamRole }[] = [
  { id: 'mia', displayName: 'Mia', role: 'owner' },
  { id: 'sam', displayName: 'Sam', role: 'member' },
  { id: 'ben', displayName: 'Ben', role: 'member' }
]
const nameOf = (id: string) => people.find((person) => person.id === id)?.displayName

type State = {
  grants: { userId: string; projectId: string }[]
  sharing: { userId: string; agentSessionId: string; level: string }[]
  audience: string
  memberMay: string[]
  invites: { id: string; email: string; role: TeamRole; expiresAt: number }[]
  limits: TeamAgentLimits
}
const freshState = (): State => ({
  grants: [{ userId: 'sam', projectId: 'repo-1' }],
  sharing: [],
  audience: 'project',
  memberMay: [],
  invites: [{ id: 'invite-1', email: 'lee@example.com', role: 'member', expiresAt: 0 }],
  limits: {
    codex: {
      models: [
        { id: 'gpt-5.4', label: 'GPT-5.4' },
        { id: 'gpt-5.1-codex', label: 'GPT-5.1 Codex' }
      ],
      efforts: ['low', 'medium']
    }
  }
})
let state = freshState()

export function resetMockTeamState(): void {
  state = freshState()
}

const preview = () => ({
  id: 'preview-1',
  port: 5173,
  audience: state.audience,
  url: 'https://preview-abc.example.com',
  startedBy: null,
  canChange: true
})

function answerFor(method: string, params: Record<string, string>): unknown {
  const now = Date.now()
  const users = people.map((person) => ({
    email: `${person.id}@example.com`,
    status: 'active',
    ...person
  }))
  switch (method) {
    case 'team.me':
      return {
        user: users[0],
        permissions: [...TEAM_ROLE_CHOICES.admin, 'team.settings.manage'],
        linksRepositories: true,
        previewsApps: true,
        keepsPictures: true
      }
    case 'team.pictures.read':
      return { pictures: [{ id: 'sam', version: '1', jpeg: ONE_PIXEL }] }
    case 'team.account.setPicture':
      return { version: '1' }
    case 'team.github.status':
      return { connected: true, login: 'mia-example' }
    case 'team.devices.list':
      return {
        devices: [
          { deviceId: 'phone', name: 'iPhone', userId: 'mia', ago: 0 },
          { deviceId: 'browser', name: 'Chrome on macOS', userId: 'mia', ago: HOUR },
          { deviceId: 'sams', name: 'Android phone', userId: 'sam', ago: 3 * HOUR }
        ].map(({ ago, ...device }) => ({
          ...device,
          person: nameOf(device.userId),
          lastSeenAt: now - ago,
          current: ago === 0,
          canEnd: true
        }))
      }
    case 'team.members.list':
      return { members: users }
    case 'team.invites.list':
      return { invites: state.invites.map((one) => ({ ...one, expiresAt: now + 48 * HOUR })) }
    case 'team.invites.create':
      return {
        invite: { ...state.invites[0], expiresAt: now + 72 * HOUR },
        url: 'https://team.example.com/team/invite#example'
      }
    case 'team.audit.list':
      return {
        entries: [
          {
            id: 1,
            at: now - HOUR,
            action: 'auth.sign_in',
            actor: { id: 'sam', name: 'Sam' },
            target: null,
            detail: {}
          }
        ],
        more: false
      }
    case 'team.roles.get':
      return {
        roles: { admin: TEAM_ROLE_CHOICES.admin, member: state.memberMay }
      }
    case 'team.roles.setPermission':
      state.memberMay = params.allowed ? [params.permission!] : []
      return { roles: { admin: TEAM_ROLE_CHOICES.admin, member: state.memberMay } }
    case 'team.agentLimits.get':
      return { limits: state.limits }
    case 'bots.list':
      return { bots: [], botsEnabled: true, hideBotCreatedWorkspaces: false }
    case 'bots.groups.list':
      return { groups: [] }
    case 'bots.agentChoices':
      return {
        newChatAgents: [
          { agent: 'claude' },
          { agent: 'codex' },
          { agent: 'opencode' },
          { agent: 'gemini' },
          { agent: 'cursor', unavailable: 'not-installed' }
        ]
      }
    case 'agentSession.modelCatalog':
      return mockAgentModels(params.agent!)
    case 'team.projects.list':
      return { grants: state.grants }
    case 'team.projects.grant':
      state.grants.push({ userId: params.userId!, projectId: params.projectId! })
      return {}
    case 'team.projects.revoke':
      state.grants = state.grants.filter(
        (one) => one.userId !== params.userId || one.projectId !== params.projectId
      )
      return {}
    case 'team.projects.github.list':
      return {
        linked: [{ repoId: 1, fullName: 'example/web', canPush: true, addedBy: 'Mia' }],
        found: [{ remote: 'fork', fullName: 'mia-example/web', canLink: true }],
        canUnlink: true
      }
    case 'team.previews.list':
      return {
        address: 'web',
        apps: [
          { port: 5173, startedBy: 'you' },
          { port: 8080, startedBy: 'project' }
        ],
        previews: [preview()]
      }
    case 'team.previews.setAudience':
      state.audience = params.audience!
      return preview()
    case 'team.terminals.describe':
      return {
        terminals: [params.terminals ?? []].flat().map((terminal) => {
          const owner = terminal === 'term-1' ? 'sam' : 'mia'
          return {
            terminal,
            owner: { id: owner, displayName: nameOf(owner) },
            access: owner === 'mia' ? 'own' : 'control'
          }
        }),
        canShare: true
      }
    case 'team.workspaces.describe': {
      const [mia, sam] = people.map(({ id, displayName }) => ({
        id,
        displayName,
        isYou: id === 'mia'
      }))
      return {
        workspaces: [params.workspaces ?? []].flat().map((workspace) => ({
          workspace,
          madeBy: workspace.endsWith('/manta-1') ? sam : mia,
          sessionsOf: [mia]
        }))
      }
    }
    case 'team.sessionAccess.list':
      return { grants: state.sharing }
    case 'team.sessionAccess.grant':
      state.sharing = [
        { userId: params.userId!, agentSessionId: params.terminal!, level: params.level! }
      ]
      return {}
    case 'folderWorkspace.list':
      return { folderWorkspaces: [] }
    default:
      return undefined
  }
}

function saveAgentLimit({ agent, limit }: { agent: string; limit: TeamAgentLimit | null }): void {
  const { [agent]: _previous, ...others } = state.limits
  state.limits = limit?.models || limit?.efforts ? { ...others, [agent]: limit } : others
}

/** Without `team` this is a host like any other: it refuses to say who somebody is. */
export function handleMockTeamRequest(
  request: RpcRequest,
  respond: RpcRespond,
  success: Success,
  error: ErrorResponse,
  team = false
): boolean {
  if (!team) {
    if (request.method !== 'team.me') {
      return false
    }
    respond(error(request.id, 'forbidden', 'This server has no team.'))
    return true
  }
  if (request.method === 'team.agentLimits.set') {
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only the team page sends this.
    const change = request.params as { agent: string; limit: TeamAgentLimit | null }
    const refusal = refusedAgentLimit(change.limit)
    if (refusal) {
      respond(error(request.id, 'invalid_argument', refusal))
      return true
    }
    saveAgentLimit(change)
    respond(success(request.id, { limits: state.limits }))
    return true
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the calls answered above carry only texts.
  const answer = answerFor(request.method, (request.params ?? {}) as Record<string, string>)
  if (answer === undefined) {
    return false
  }
  respond(success(request.id, answer))
  return true
}
