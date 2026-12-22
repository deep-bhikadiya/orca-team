// Orca Team: every project, workspace, chat and terminal a call's params name, wherever they sit in them.
import type { OrcaRuntimeService } from '../../runtime/orca-runtime'
import { resolveAgentConversation } from '../../runtime/agent-conversations/agent-conversation-address'
import { agentConversationPlaces } from '../../runtime/agent-conversations/agent-conversation-list'
import { getStructuredAgentSessionHost } from '../../native-chat/agent-session-wire/host/structured-agent-session-registry'
import { projectOfWorkspaceKey, projectOfWorktree } from './team-project-ids'

type Row = Record<string, unknown>
const isRow = (value: unknown): value is Row => typeof value === 'object' && value !== null

export type NamedInCall = {
  /** Project ids the params spell out. */
  projects: string[]
  /** Workspaces named by path, branch, name or issue: only the runtime knows whose they are. */
  selectors: string[]
  chats: string[]
  /** Agents `agent.show|read|send|wait` address by Orca session id: a chat, or one in a terminal. */
  agents: string[]
  /** The call types into the agent, so watching its terminal isn't enough. */
  drivesAgent?: true
}

export const WORKSPACE_FIELDS: ReadonlySet<string> = new Set([
  'worktree',
  'worktreeId',
  'worktreeIds',
  'parentWorktree',
  'parentWorkspace',
  'workspace',
  'workspaceId',
  'workspaceIds',
  'workspaceKey'
])
const REPO_FIELDS: ReadonlySet<string> = new Set(['repo', 'repoId', 'repoIds'])
const CHAT_FIELDS: ReadonlySet<string> = new Set(['sessionId', 'sessionIds'])
// These name their own services' workspaces, repos and projects in the same fields.
const OTHER_SERVICES = /^(linear|jira|bots|google|connector|github\.project)\./
const MAX_DEPTH = 6

export function namedInCall(method: string, params: unknown): NamedInCall {
  const named: NamedInCall = { projects: [], selectors: [], chats: [], agents: [] }
  const foreign = OTHER_SERVICES.test(method)
  const read = (field: string, value: string): void => {
    if (WORKSPACE_FIELDS.has(field)) {
      const project = projectOfWorkspaceKey(value) ?? projectOfWorktree(value)
      if (project) {
        named.projects.push(project)
      } else if (!foreign && value) {
        named.selectors.push(value)
      }
    } else if (field === 'folderWorkspaceId') {
      named.projects.push(`folder:${value}`)
    } else if (CHAT_FIELDS.has(field)) {
      named.chats.push(value)
    } else if (!foreign && value && REPO_FIELDS.has(field)) {
      named.projects.push(value.startsWith('id:') ? value.slice(3) : value)
    }
  }
  const walk = (value: unknown, depth: number): void => {
    if (!isRow(value) || depth > MAX_DEPTH) {
      return
    }
    for (const [field, entry] of Object.entries(value)) {
      for (const item of Array.isArray(entry) ? entry : [entry]) {
        if (typeof item === 'string') {
          read(field, item)
        } else {
          walk(item, depth + 1)
        }
      }
    }
  }
  walk(params, 0)
  if (isRow(params) && typeof params.projectId === 'string' && params.projectId && !foreign) {
    const id = params.projectId
    named.projects.push(id.startsWith('id:') ? id.slice(3) : id)
  }
  if (/^agent\.(show|read|send|wait)$/.test(method) && isRow(params)) {
    named.agents.push(...(typeof params.id === 'string' ? [params.id] : []))
    if (method === 'agent.send') {
      named.drivesAgent = true
    }
  }
  return named
}

/** The project a chat runs in; undefined for one this server doesn't know. */
export function projectOfChat(sessionId: string): string | undefined {
  const workspace =
    getStructuredAgentSessionHost()?.deps.store.getConversation(sessionId)?.location.workspaceId
  return projectOfWorkspaceKey(workspace) ?? projectOfWorktree(workspace)
}

/** An agent addressed by id is the member's when its chat's project is, or when it runs in a terminal of
 *  one of their projects that they may see. */
async function agentIsTheirs(
  id: string,
  runtime: OrcaRuntimeService,
  member: Reach,
  drives: boolean
): Promise<boolean> {
  const agent = await resolveAgentConversation(runtime, id).catch(() => null)
  if (!agent) {
    return true
  }
  if (agent.kind === 'chat') {
    const workspace = agent.record.location.workspaceId
    return (
      member.has(projectOfWorkspaceKey(workspace) ?? projectOfWorktree(workspace)) &&
      !(drives && member.isAnothers(agent.record.sessionId))
    )
  }
  const places = await agentConversationPlaces(runtime, agent)
  return places.some((place) => {
    const access = member.terminal(runtime.getTerminalHandleForPaneKey(place.paneKey) ?? undefined)
    return (
      member.has(projectOfWorktree(place.worktreeId)) &&
      access !== null &&
      !(drives && access === 'view')
    )
  })
}

type Reach = {
  has: (project: string | undefined) => boolean
  terminal: (handle: string | undefined) => unknown
  isAnothers: (handle: string) => boolean
}

/** Whether a workspace, chat or agent the call names belongs to a project the member doesn't have. One that
 *  resolves to nothing is left to the call, which reports it as missing. */
export async function namesOtherProject(
  { selectors, chats, agents, drivesAgent }: NamedInCall,
  runtime: OrcaRuntimeService,
  member: Reach
): Promise<boolean> {
  const { has } = member
  if (chats.some((chat) => projectOfChat(chat) !== undefined && !has(projectOfChat(chat)))) {
    return true
  }
  for (const agent of agents) {
    if (!(await agentIsTheirs(agent, runtime, member, drivesAgent === true))) {
      return true
    }
  }
  for (const selector of new Set(selectors)) {
    const found = await runtime
      .showManagedWorktree(selector, undefined, { matchFolders: true })
      .then(({ id }) => ({ project: projectOfWorktree(id) }))
      // Two workspaces answer to it: which one a call picks could be another project's.
      .catch((error: unknown) =>
        error instanceof Error && error.message.includes('ambiguous')
          ? { project: undefined }
          : null
      )
    if (found && !has(found.project)) {
      return true
    }
  }
  return false
}
