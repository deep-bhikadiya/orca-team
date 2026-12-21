// Orca Team: members work only in the projects an admin granted them. A call that names another
// project is refused, and the main lists are kept to their projects. Owner and admins see everything.
//
// A project is a repo id, or `folder:<id>` for a folder workspace. With one shared service account a
// member's shell can still read other checkouts on disk; this narrows what Orca shows and does for them.
import type { RpcCallerScope } from '../../runtime/rpc/callers/rpc-caller-scope'
import type { RpcMethod, RpcStreamingMethod } from '../../runtime/rpc/core'
import { isStreamingMethod } from '../../runtime/rpc/core'
import { splitWorktreeId } from '../../../shared/worktree/id'
import { activeTeamDirectory } from './team-directory'

type Row = Record<string, unknown>
const isRow = (value: unknown): value is Row => typeof value === 'object' && value !== null
const text = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined)

/** The project a worktree id or `id:` selector belongs to; undefined for anything else. */
export function projectOfWorktree(value: string | undefined): string | undefined {
  if (!value) {
    return undefined
  }
  const id = value.startsWith('id:') ? value.slice(3) : value
  if (id.startsWith('folder:')) {
    return id.split('::')[0]
  }
  return splitWorktreeId(id)?.repoId || undefined
}

function projectOfRepoSelector(value: string | undefined): string | undefined {
  if (!value) {
    return undefined
  }
  return value.startsWith('id:') ? value.slice(3) : value
}

/** Every project a call's params name, by the field names Orca's methods use for them. */
export function projectsNamedBy(params: unknown): string[] {
  if (!isRow(params)) {
    return []
  }
  const target = isRow(params.target) ? params.target : {}
  const named = [
    projectOfWorktree(text(params.worktreeId)),
    projectOfWorktree(text(params.worktree)),
    projectOfWorktree(text(target.worktree)),
    projectOfRepoSelector(text(params.repoId)),
    projectOfRepoSelector(text(params.repo)),
    projectOfRepoSelector(text(params.projectId)),
    text(params.folderWorkspaceId) ? `folder:${text(params.folderWorkspaceId)}` : undefined
  ]
  return named.filter((project): project is string => project !== undefined)
}

type Membership = {
  has: (project: string | undefined) => boolean
  /** Theirs, granted view or control, or null: another person's terminal (or one nobody recorded). */
  terminal: (handle: string | undefined) => 'owner' | 'view' | 'control' | null
}

/** Calls that only look at a terminal; everything else on one needs it to be theirs or `control`. */
const TERMINAL_VIEW_METHODS: ReadonlySet<string> = new Set([
  'terminal.read',
  'terminal.show',
  'terminal.wait',
  'terminal.list'
])

/** The project test for a restricted member's call; null when the caller sees every project. */
export function teamProjectMembership(scope: RpcCallerScope | undefined): Membership | null {
  const directory = activeTeamDirectory()
  if (!directory || scope?.kind !== 'runtime-paired') {
    return null
  }
  const principal = directory.principalFor(scope.teamDeviceIds ?? [])
  if (principal.kind !== 'member' || principal.role !== 'member') {
    return null
  }
  const granted = directory.projectsOf(principal.userId)
  return {
    has: (project) => project !== undefined && granted.has(project),
    terminal: (handle) => (handle ? directory.terminalAccess(principal.userId, handle) : null)
  }
}

type Filter = (result: unknown, member: Membership) => unknown

function keepRows(field: string, projectOfRow: (row: Row) => string | undefined): Filter {
  return (result, member) => {
    const rows = isRow(result) ? result[field] : undefined
    if (!isRow(result) || !Array.isArray(rows)) {
      return result
    }
    const kept = rows.filter((row) => isRow(row) && member.has(projectOfRow(row)))
    return {
      ...result,
      [field]: kept,
      ...('totalCount' in result ? { totalCount: kept.length } : {})
    }
  }
}

const LISTS: Readonly<Record<string, Filter>> = {
  'repo.list': keepRows('repos', (row) => text(row.id)),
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
  'terminal.list': (result, member) =>
    keepRows('terminals', (row) =>
      member.terminal(text(row.handle)) ? projectOfWorktree(text(row.worktreeId)) : undefined
    )(result, member),
  'agent.list': keepRows('agents', (row) => projectOfWorktree(text(row.worktreeId)))
}

export type TeamProjectAdmission<M> = { method: M } | { refusal: string }

/** Refuses a call naming a project the member was not granted, and narrows the lists they read. */
export function admitTeamProjectCall<M extends RpcMethod | RpcStreamingMethod>(
  scope: RpcCallerScope | undefined,
  method: M,
  params: unknown
): TeamProjectAdmission<M> {
  const member = teamProjectMembership(scope)
  if (!member) {
    return { method }
  }
  if (projectsNamedBy(params).some((project) => !member.has(project))) {
    return { refusal: 'You do not have access to that project. Ask a team admin to add you.' }
  }
  const handle = isRow(params) ? text(params.terminal) : undefined
  if (handle !== undefined) {
    const access = member.terminal(handle)
    if (access === null || (access === 'view' && !TERMINAL_VIEW_METHODS.has(method.name))) {
      return {
        refusal:
          access === 'view'
            ? 'You can watch this session but not control it.'
            : "This is another person's session. Ask a team admin for access."
      }
    }
  }
  const filter = LISTS[method.name]
  if (!filter || isStreamingMethod(method)) {
    return { method }
  }
  const handler: RpcMethod['handler'] = async (handlerParams, context) =>
    filter(await method.handler(handlerParams, context), member)
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only a unary method's handler is replaced, with one of the same signature.
  return { method: { ...method, handler } as M }
}
