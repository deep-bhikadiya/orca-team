// Orca Team: members work only in the projects an admin granted them or they created. A call that names another
// project is refused, and the main lists are kept to their projects. Owner and admins see everything.
//
// A project is a repo id, or `folder:<id>` for a folder workspace. With one shared service account a
// member's shell can still read other checkouts on disk; this narrows what Orca shows and does for them.
import type { RpcCallerScope } from '../../runtime/rpc/callers/rpc-caller-scope'
import type { RpcContext, RpcMethod, RpcStreamingMethod } from '../../runtime/rpc/core'
import { isStreamingMethod } from '../../runtime/rpc/core'
import { TeamAdminError } from '../admin/team-admin-service'
import {
  namedInCall,
  namesNoPage,
  namesOtherProject,
  type NamedInCall
} from './team-named-projects'
import { projectOfWorktree } from './team-project-ids'
import { activeTeamDirectory, type TeamDirectory } from './team-directory'
import { withTeamProjectCreation } from './team-project-creation'
import { withClonedRepositoryLink } from './team-clone-link'
import { ownListChanges } from './team-list-changes'
import { withTeamMcpServers } from './team-mcp-servers'
import { TEAM_OTHERS_SESSION } from '../../../shared/team/team-records'
import { withChatRecords } from './team-chat-records'
import { withTeamPathScope } from './team-path-scope'
import { checkingFirst } from './team-first-checks'
import { withTeamRestartOffers } from './team-restart-offers'
import { withAllowedChoices } from '../agent-limits/member-choices'
import { withPaneMakers } from '../attribution/team-made-panes'
import { withProjectFolderPicker } from './team-project-places'
import { checksChatAsTerminal, withTeamOrchestration } from './team-orchestration-scope'
import { withServerWideCalls } from './team-server-wide'
import { withTeamStreamScope } from './team-stream-scope'
import {
  admitSessionContent,
  carriesSessionContent,
  narrowSessionContent
} from './team-session-content'
import { carriesSessionStatus, layoutNarrower, narrowSessionStatus } from './team-session-status'
import { endsAnothersSession, terminalsEndedBy } from './team-ended-sessions'
import { panesPlacedBy, placesAnothersPane } from './team-placed-panes'
import { withTeamTerminalStreams, type TerminalReach } from './team-terminal-scope'
import { isStructuredWorkerHandle } from '#shared/orchestration/workers/structured-worker-handle'
import { isTerminalHandle } from '#shared/terminal/terminal-handle-prefix'
import { areTeamAccountsEnabled } from '../accounts/given-files'
import { refusesBotCall, withOwnBots, withTeamBots } from '../bots/team-bot-calls'
import { forItsBot } from '../bots/team-bot-caller'
import { botHomeRefusal } from '../bots/team-bot-home-changes'
import { viewerOf } from '../bots/team-bot-people'
import { withWorkerReports } from '../bots/team-worker-reports'

type Row = Record<string, unknown>
const isRow = (value: unknown): value is Row => typeof value === 'object' && value !== null
const text = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined)

type Membership = TerminalReach & {
  userId: string
  has: (project: string | undefined) => boolean
  projects: () => ReadonlySet<string>
  /** The home of the bot that makes the call, from one of its chats. */
  botHome?: string
}

/** Calls that only look at a terminal; everything else on one needs it to be theirs or `control`. */
const TERMINAL_VIEW_METHODS: ReadonlySet<string> = new Set([
  'terminal.read',
  'terminal.show',
  'terminal.wait',
  'terminal.list',
  'terminal.subscribe'
])

/** The project test for a restricted member's call; null when the caller sees every project. */
export function teamProjectMembership(scope: RpcCallerScope | undefined): Membership | null {
  const directory = activeTeamDirectory()
  if (!directory || !scope || scope.kind === 'bot-share') {
    return null
  }
  if (scope.kind === 'owner') {
    return scope.teamBotHome ? botMembership(directory, scope.teamBotHome) : null
  }
  const principal = directory.principalFor(scope.teamDeviceIds ?? [])
  return principal.kind === 'member' && principal.role === 'member'
    ? membershipOf(directory, principal.userId)
    : null
}

function membershipOf(directory: TeamDirectory, userId: string): Membership {
  return {
    userId,
    // Read on every use: a stream outlives the grants it was opened with.
    projects: () => directory.projectsOf(userId),
    has: (project) => project !== undefined && directory.projectsOf(userId).has(project),
    terminal: (handle) => (handle ? directory.terminalAccess(userId, handle) : null),
    isAnothers: (handle) =>
      directory.terminalOwner(handle) !== undefined &&
      !['owner', 'control'].includes(directory.terminalAccess(userId, handle) ?? '')
  }
}

/** A bot reaches what its person does. Where chats have accounts of their own it reaches no terminal, which runs under
 *  the person's, and the bot of an admin no bot of others. */
function botMembership(directory: TeamDirectory, botHome: string): Membership | null {
  const person = directory.botPerson(botHome)
  const isWalled = areTeamAccountsEnabled()
  if (!person || (person.role !== 'member' && !isWalled)) {
    return null
  }
  const theirs = membershipOf(directory, person.id)
  const isTerminal = (handle: string): boolean =>
    isTerminalHandle(handle) && !isStructuredWorkerHandle(handle)
  return {
    ...theirs,
    botHome,
    has: (project) =>
      theirs.has(project) ||
      (person.role !== 'member' && project !== undefined && !directory.isBotHome(project)),
    ...(isWalled
      ? {
          terminal: (handle) => (handle && isTerminal(handle) ? null : theirs.terminal(handle)),
          isAnothers: (handle) => isTerminal(handle) || theirs.isAnothers(handle)
        }
      : {})
  }
}

/** The repositories a call may look through: a member's own projects, everything for others. */
export function reposOpenTo<T extends { id: string }>(
  scope: RpcCallerScope | undefined,
  repos: readonly T[]
): T[] {
  const member = teamProjectMembership(scope)
  return repos.filter(({ id }) => !member || member.has(id))
}

type Filter = (result: unknown, member: Membership) => unknown

function keepRows(field: string, projectOfRow: (row: Row) => string | undefined): Filter {
  return (result, member) => {
    const rows = isRow(result) ? result[field] : undefined
    if (!isRow(result) || !Array.isArray(rows)) {
      return result
    }
    const places = new Map<unknown, number>()
    const kept = rows.filter((row, index) => {
      const keeps = isRow(row) && member.has(projectOfRow(row))
      if (keeps) {
        places.set(index, places.size)
      }
      return keeps
    })
    const icons = result.deferredIcons
    return {
      ...result,
      [field]: kept,
      ...('totalCount' in result ? { totalCount: kept.length } : {}),
      // Icons that are sent apart name their project by its place in the list.
      ...(Array.isArray(icons)
        ? {
            deferredIcons: icons.flatMap((icon) =>
              isRow(icon) && places.has(icon.index)
                ? [{ ...icon, index: places.get(icon.index) }]
                : []
            )
          }
        : {})
    }
  }
}

const keepKeys = (row: Row, kept: (key: string) => boolean): Row =>
  Object.fromEntries(Object.entries(row).filter(([key]) => kept(key)))

const LISTS: Readonly<Record<string, Filter>> = {
  'repo.list': (result, member) => {
    const kept = keepRows('repos', (row) => text(row.id))(result, member)
    return isRow(kept) && isRow(kept.repoIconIds)
      ? { ...kept, repoIconIds: keepKeys(kept.repoIconIds, (id) => member.has(id)) }
      : kept
  },
  'project.list': (result, member) =>
    keepRows('projects', (row) => {
      const repos = Array.isArray(row.sourceRepoIds) ? row.sourceRepoIds.map(text) : []
      return [text(row.id), ...repos].find((id) => member.has(id))
    })(result, member),
  'worktree.list': keepRows('worktrees', (row) => projectOfWorktree(text(row.id))),
  'worktree.detectedList': keepRows('worktrees', (row) => projectOfWorktree(text(row.id))),
  'worktree.ps': keepRows('worktrees', (row) => projectOfWorktree(text(row.worktreeId))),
  'folderWorkspace.list': keepRows('folderWorkspaces', (row) =>
    text(row.id) ? `folder:${text(row.id)}` : undefined
  ),
  'terminal.list': (result, member) => {
    const kept = keepRows('terminals', (row) =>
      member.terminal(text(row.handle)) ? projectOfWorktree(text(row.worktreeId)) : undefined
    )(result, member)
    if (!isRow(kept)) {
      return kept
    }
    const { visualLayouts, topologyRevisions, ...rest } = kept
    return {
      ...rest,
      ...(Array.isArray(visualLayouts)
        ? {
            visualLayouts: visualLayouts.filter(
              (row) => isRow(row) && member.has(projectOfWorktree(text(row.worktreeId)))
            )
          }
        : {}),
      ...(isRow(topologyRevisions)
        ? {
            topologyRevisions: keepKeys(topologyRevisions, (id) =>
              member.has(projectOfWorktree(id))
            )
          }
        : {})
    }
  },
  'projectHostSetup.list': keepRows('setups', (row) => text(row.repoId)),
  'session.tabs.listAll': keepRows('snapshots', (row) => projectOfWorktree(text(row.worktree))),
  'agent.list': keepRows('agents', (row) => projectOfWorktree(text(row.worktreeId)))
}

const REFUSAL = 'You do not have access to that project. Ask a team admin to add you.'

/** Settles, before the call runs, what only the runtime can say belongs to another project. */
function checkedFirst<M extends RpcMethod | RpcStreamingMethod>(
  method: M,
  params: unknown,
  named: NamedInCall,
  member: Membership
): M {
  const ended = terminalsEndedBy(method.name, params)
  const placed = panesPlacedBy(method.name, params)
  if (
    !ended &&
    !placed &&
    named.selectors.length + named.chats.length + named.pages.length + named.agents.length === 0
  ) {
    return method
  }
  const check = async (runtime: RpcContext['runtime']): Promise<void> => {
    if (await namesOtherProject(named, runtime, member)) {
      throw new TeamAdminError('forbidden', REFUSAL)
    }
    if (
      (placed && placesAnothersPane(placed, runtime, member)) ||
      (ended && (await endsAnothersSession(ended, runtime, member)))
    ) {
      throw new TeamAdminError('forbidden', TEAM_OTHERS_SESSION)
    }
  }
  return checkingFirst(method, (_params, { runtime }) => check(runtime))
}

/** Runs the call with only the session content the member may read, going in and coming out. */
function withSessionContent<M extends RpcMethod | RpcStreamingMethod>(
  method: M,
  member: Membership
): M {
  const layout = method.name === 'layout.subscribe'
  if (!layout && !carriesSessionContent(method.name) && !carriesSessionStatus(method.name)) {
    return method
  }
  const handler: RpcStreamingMethod['handler'] = async (params, context, emit) => {
    const { runtime } = context
    const admitted = admitSessionContent(method.name, params, runtime, member)
    if ('refusal' in admitted) {
      throw new TeamAdminError('forbidden', admitted.refusal)
    }
    const narrow = layout
      ? layoutNarrower(runtime, member)
      : (result: unknown): unknown =>
          narrowSessionStatus(
            method.name,
            narrowSessionContent(method.name, result, runtime, member),
            runtime,
            member
          )
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: a unary handler ignores the extra argument.
    const run = method.handler as RpcStreamingMethod['handler']
    // Only streams get an emitter.
    const send =
      emit &&
      ((frame: unknown) => {
        const kept = narrow(frame)
        if (kept !== null) {
          emit(kept)
        }
      })
    const result = narrow(await run(admitted.params, context, send))
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: a stream's own result is undefined, which no narrowing changes.
    return result as undefined
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only the handler is replaced, with one of the same signature.
  return { ...method, handler } as M
}

export type TeamProjectAdmission<M> = { method: M } | { refusal: string }

/** Refuses a call naming a project the member was not granted, and narrows the lists they read. */
export function admitTeamProjectCall<M extends RpcMethod | RpcStreamingMethod>(
  scope: RpcCallerScope | undefined,
  asked: M,
  params: unknown
): TeamProjectAdmission<M> {
  const admitted = admitCall(scope, asked, params)
  return 'method' in admitted ? { method: forItsBot(admitted.method, scope) } : admitted
}

function admitCall<M extends RpcMethod | RpcStreamingMethod>(
  scope: RpcCallerScope | undefined,
  asked: M,
  params: unknown
): TeamProjectAdmission<M> {
  if (scope?.kind === 'owner' && scope.teamWorker !== undefined) {
    return { method: withWorkerReports(asked, scope.teamWorker) }
  }
  const member = teamProjectMembership(scope)
  const called = activeTeamDirectory() ? withTeamBots(asked, viewerOf(scope)) : asked
  if (!member) {
    return {
      method: withClonedRepositoryLink(withChatRecords(withPaneMakers(called), scope), scope)
    }
  }
  const notForBots =
    refusesBotCall(called.name, params, member) ?? botHomeRefusal(called.name, params)
  if (notForBots) {
    return { refusal: notForBots }
  }
  const named = namedInCall(called.name, params)
  if (named.projects.some((project) => !member.has(project))) {
    return { refusal: REFUSAL }
  }
  if (namesNoPage(called.name, named)) {
    return { refusal: 'Name the workspace or the page this is for.' }
  }
  const answered = withChatRecords(withTeamRestartOffers(withPaneMakers(called), member), scope)
  const own = withOwnBots(withAllowedChoices(answered), params, member)
  const content = withSessionContent(own, member)
  const scoped = withServerWideCalls(withTeamPathScope(content, member), member)
  const method = checkedFirst(withTeamOrchestration(scoped, member), params, named, member)
  const handle = isRow(params) ? text(params.terminal) : undefined
  if (handle !== undefined && !checksChatAsTerminal(called, handle)) {
    const access = member.terminal(handle)
    if (access === null || (access === 'view' && !TERMINAL_VIEW_METHODS.has(method.name))) {
      return {
        refusal:
          access === 'view' ? 'You can watch this session but not control it.' : TEAM_OTHERS_SESSION
      }
    }
  }
  if (isStreamingMethod(method)) {
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: a streaming method stays a streaming method of the same signature.
    return { method: withTeamTerminalStreams(withTeamStreamScope(method, member.has), member) as M }
  }
  if (method.name === 'files.browseServerDir') {
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only a unary method's handler is replaced, with one of the same signature.
    return { method: withProjectFolderPicker(method, member.has) as M }
  }
  const filter = LISTS[method.name]
  if (!filter) {
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: a unary method stays a unary method of the same signature.
    const created = withTeamMcpServers(
      withTeamProjectCreation(method, member.userId, member.has),
      member
    ) as M
    return { method: withClonedRepositoryLink(created, scope) }
  }
  const handler: RpcMethod['handler'] = (handlerParams, context) =>
    ownListChanges(method.name, handlerParams, async (whole) =>
      filter(await method.handler(whole, context), member)
    )
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only a unary method's handler is replaced, with one of the same signature.
  return { method: { ...method, handler } as M }
}
