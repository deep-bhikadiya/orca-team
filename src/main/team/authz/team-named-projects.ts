// Orca Team: every project, workspace, chat and terminal a call's params name, wherever they sit in them.
import { AGENT_CONVERSATION_REFUSAL_CODES as CODES } from '#shared/agent-conversations/agent-conversation-contracts'
import { hasRuntimeRpcErrorCode } from '#shared/remote-runtime/rpc/runtime-rpc-error-code'
import type { OrcaRuntimeService } from '../../runtime/orca-runtime'
import { AgentConversationRefusal } from '../../runtime/agent-conversations/agent-conversation-refusal'
import { resolveAgentConversation } from '../../runtime/agent-conversations/agent-conversation-address'
import { readAgentSessionRecordStore } from '../../runtime/orchestration/addressing/session-lineage/structured-session-lineage'
import { agentConversationPlaces } from '../../runtime/agent-conversations/agent-conversation-list'
import { getStructuredAgentSessionHost } from '../../native-chat/agent-session-wire/host/structured-agent-session-registry'
import { getRuntimeBrowserPageRegistry } from '../../runtime/browser/client-pages/runtime-browser-page-registry'
import { runtimeBrowserEngineWorktreeIdForTab } from '../../runtime/browser/installation/runtime-browser-commands-factory'
import { chatOfScratchFolder, scratchFolderNamed } from './team-chat-scratch'
import { terminalOfPane } from './team-pane-person'
import { projectOfWorkspaceKey, projectOfWorktree } from './team-project-ids'

type Row = Record<string, unknown>
const isRow = (value: unknown): value is Row => typeof value === 'object' && value !== null

export type NamedInCall = {
  /** Project ids the params spell out. */
  projects: string[]
  /** Workspaces named by path, branch, name or issue: only the runtime knows whose they are. */
  selectors: string[]
  chats: string[]
  /** Browser pages. */
  pages: string[]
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
  'workspaceKey',
  // Where a tab is moved to.
  'toWorkspace',
  // The task whose checkout a review is read for.
  'taskFolderWorktreeId',
  // Another one the new agent is trusted to work in.
  'trustWorktreeId',
  // A chat's own folder, which stands in for a workspace.
  'scratchFolder'
])
/** A workspace is named by its selector, or by one that only counts on the server it was read from. */
export const selectorIn = (worktree: unknown): unknown =>
  isRow(worktree) && typeof worktree.selector === 'string' ? worktree.selector : worktree

const REPO_FIELDS: ReadonlySet<string> = new Set(['repo', 'repoId', 'repoIds'])
const PAGE_FIELDS: ReadonlySet<string> = new Set(['page', 'browserPageId'])
/** A computer that shows pages itself reports on them under its own lease. */
const PAGE_CALL = /^browser\.(?!clientHost\.)/
/** Browser calls about no page. Any other that names none acts on whichever page was used last. */
const PAGELESS =
  /^browser\.(profile|extension|identity|clientHost|download|releaseDownload|readPrint|releasePrint|pagePromptAnswer|fileChooserAnswer|screencast\.(ack|unsubscribe))/

/** A browser call that leaves open whose page it means, or a new terminal without a workspace: Orca takes
 *  whichever its own window shows. */
export function namesNoPage(method: string, named: NamedInCall): boolean {
  return (
    (method === 'terminal.create' || (method.startsWith('browser.') && !PAGELESS.test(method))) &&
    named.projects.length + named.selectors.length + named.pages.length === 0
  )
}

const CHAT_FIELDS: ReadonlySet<string> = new Set(['sessionId', 'sessionIds'])
// These name their own services' workspaces, repos and projects in the same fields.
const OTHER_SERVICES = /^(linear|jira|bots|google|connector|github\.project)\./
const MAX_DEPTH = 6

/** Calls about a project's repository on GitHub. Those about a board there name no project of this server. */
export const GITHUB_CALL = /^github\.(?!project\.)/
export const isGitHubRepository = (field: string, value: unknown): value is Row =>
  isRow(value) &&
  (field === 'prRepo' || field === 'ownerRepo' || (field === 'target' && value.kind === 'slug'))

export function namedInCall(method: string, params: unknown): NamedInCall {
  const named: NamedInCall = { projects: [], selectors: [], chats: [], pages: [], agents: [] }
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
    } else if (PAGE_FIELDS.has(field) && PAGE_CALL.test(method)) {
      named.pages.push(value)
    } else if (!foreign && value && REPO_FIELDS.has(field)) {
      named.projects.push(value.startsWith('id:') ? value.slice(3) : value)
    }
  }
  const walk = (value: unknown, depth: number, isOnGitHub = false): void => {
    if (!isRow(value) || depth > MAX_DEPTH) {
      return
    }
    for (const [field, entry] of Object.entries(value)) {
      if (isOnGitHub && field === 'repo') {
        continue
      }
      for (const item of Array.isArray(entry) ? entry : [entry]) {
        const spelled = WORKSPACE_FIELDS.has(field) ? selectorIn(item) : item
        if (typeof spelled === 'string') {
          read(field, spelled)
        } else {
          // `{owner, repo}` is a repository on GitHub, which team-server-wide.ts checks.
          walk(item, depth + 1, GITHUB_CALL.test(method) && isGitHubRepository(field, item))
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

const NAMES_NO_AGENT: ReadonlySet<string> = new Set([
  CODES.unknown,
  CODES.invalidId,
  CODES.providerId,
  CODES.terminalHandle
])

/** Whose an agent addressed by id is: the member's when its chat's project is, or when it runs in a terminal of
 *  one of their projects that they may see. `unknown` for one this server does not have; when it can't tell, the
 *  agent counts as someone else's. */
export async function agentReach(
  id: string,
  runtime: OrcaRuntimeService,
  member: Reach,
  drives: boolean
): Promise<'theirs' | 'others' | 'unknown'> {
  try {
    // Looking an agent up takes records that can't be opened for having none, and the call itself tries again.
    await (readAgentSessionRecordStore() ?? runtime.parts.host.openAgentSessionRecordStore())
  } catch {
    return 'others'
  }
  const agent = await resolveAgentConversation(runtime.parts.host, id).catch((error: unknown) =>
    error instanceof AgentConversationRefusal && NAMES_NO_AGENT.has(error.code)
      ? ('unknown' as const)
      : ('others' as const)
  )
  if (typeof agent === 'string') {
    return agent
  }
  if (agent.kind === 'chat') {
    const workspace = agent.record.location.workspaceId
    return member.has(projectOfWorkspaceKey(workspace) ?? projectOfWorktree(workspace))
      ? 'theirs'
      : 'others'
  }
  const places = await agentConversationPlaces(runtime, runtime.parts.sessions, agent)
  const seen = places.some((place) => {
    const access = member.terminal(terminalOfPane(place.paneKey, runtime))
    return (
      member.has(projectOfWorktree(place.worktreeId)) &&
      access !== null &&
      !(drives && access === 'view')
    )
  })
  return seen ? 'theirs' : 'others'
}

/** The project of a browser page, open on the server or on someone's own computer. */
export function projectOfPage(pageId: string, runtime: OrcaRuntimeService): string | undefined {
  const workspace =
    runtimeBrowserEngineWorktreeIdForTab(pageId) ??
    getRuntimeBrowserPageRegistry(runtime).getPage(pageId)?.workspaceId
  return projectOfWorkspaceKey(workspace) ?? projectOfWorktree(workspace)
}

export type Reach = {
  has: (project: string | undefined) => boolean
  terminal: (handle: string | undefined) => unknown
}

/** Whether a chat is on record and not the member's to use. The chat host starts late and may not know it
 *  yet, so its saved record decides. */
async function isOutsideReach(
  sessionId: string,
  runtime: OrcaRuntimeService,
  member: Reach
): Promise<boolean> {
  const store = await runtime.parts.host.openAgentSessionRecordStore()
  const workspace = store.getConversation(sessionId)?.location.workspaceId
  if (workspace === undefined) {
    return false
  }
  const project = projectOfWorkspaceKey(workspace) ?? projectOfWorktree(workspace)
  // A chat in no project is only its starter's.
  return project === undefined ? member.terminal(sessionId) !== 'owner' : !member.has(project)
}

/** Whether a chat's scratch folder is the member's to open. One whose chat is gone is nobody's. */
export async function reachesScratchFolder(
  folder: string,
  runtime: OrcaRuntimeService,
  member: Reach
): Promise<boolean> {
  const chat = chatOfScratchFolder(folder, await runtime.parts.host.openAgentSessionRecordStore())
  return chat !== undefined && !(await isOutsideReach(chat, runtime, member))
}

/** Whether a workspace, chat or agent the call names belongs to a project the member doesn't have. One that
 *  resolves to nothing is left to the call, which reports it as missing. */
export async function namesOtherProject(
  { selectors, chats, pages, agents, drivesAgent }: NamedInCall,
  runtime: OrcaRuntimeService,
  member: Reach
): Promise<boolean> {
  const { has } = member
  for (const chat of new Set(chats)) {
    if (!has(projectOfChat(chat)) && (await isOutsideReach(chat, runtime, member))) {
      return true
    }
  }
  if (
    pages.some((page) => {
      const project = projectOfPage(page, runtime)
      // One this server can't place is nobody's to use.
      return !has(project)
    })
  ) {
    return true
  }
  for (const agent of agents) {
    if ((await agentReach(agent, runtime, member, drivesAgent === true)) === 'others') {
      return true
    }
  }
  for (const selector of new Set(selectors)) {
    const scratch = scratchFolderNamed(selector)
    if (scratch) {
      if (!(await reachesScratchFolder(scratch, runtime, member))) {
        return true
      }
      continue
    }
    const found = await runtime.parts.catalog
      .showManagedWorktree(selector, undefined, { matchFolders: true })
      .then(({ id }) => ({ project: projectOfWorktree(id) }))
      // Two workspaces answer to it: which one a call picks could be another project's.
      .catch((error: unknown) =>
        error instanceof Error &&
        (error.message.includes('ambiguous') || hasRuntimeRpcErrorCode(error, 'selector_ambiguous'))
          ? { project: undefined }
          : null
      )
    if (found && !has(found.project)) {
      return true
    }
  }
  return false
}
