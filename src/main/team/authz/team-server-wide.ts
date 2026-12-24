// Orca Team: calls that Orca answers for the whole server, or that name a webhook, group, setup, port or pane
// without saying whose project it is in. A member gets what is about their projects; the rest is refused.
import { getAutomationRunRepoId } from '../../../shared/automations/history/automation-run-identity'
import { isThreadHomeRequestOrGroup } from '../../../shared/folder-workspaces/thread-home'
import { TEAM_OTHERS_SESSION } from '../../../shared/team/team-records'
import type { OrcaRuntimeService } from '../../runtime/orca-runtime'
import type { RpcMethod, RpcStreamingMethod } from '../../runtime/rpc/core'
import { TeamAdminError } from '../admin/team-admin-service'
import { projectOfWorkspaceKey, projectOfWorktree } from './team-project-ids'
import { withoutOtherProjects, type SessionReach } from './team-session-content'

type Row = Record<string, unknown>
const isRow = (value: unknown): value is Row =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const row = (value: unknown): Row => (isRow(value) ? value : {})
const rows = (value: unknown): Row[] => (Array.isArray(value) ? value.filter(isRow) : [])
const text = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined)

type Rule = {
  /** Why the member may not make this call. */
  refuses?: (
    params: Row,
    runtime: OrcaRuntimeService,
    member: SessionReach
  ) => string | undefined | Promise<string | undefined>
  /** The part of the answer that is about their projects. */
  keeps?: (result: Row, runtime: OrcaRuntimeService, member: SessionReach) => unknown
}

const NOT_YOURS = 'You do not have access to that project. Ask a team admin to add you.'
const NOT_YOUR_GROUP =
  'This group holds projects you do not have. Ask a team admin to change it for you.'

const projectOf = (id: string | undefined): string | undefined =>
  projectOfWorkspaceKey(id) ?? projectOfWorktree(id)

/** A webhook starts an automation, so it is in that automation's project. */
function ownsWebhook(hookId: unknown, runtime: OrcaRuntimeService, member: SessionReach): boolean {
  const service = runtime.getWebhooks()
  // Without webhooks here the call says so itself, as it does for one that is gone.
  return !service || member.has(getAutomationRunRepoId(service.automationOf(String(hookId))))
}

const WEBHOOK: Rule = {
  refuses: ({ hookId }, runtime, member) =>
    ownsWebhook(hookId, runtime, member) ? undefined : NOT_YOURS
}

/** Which project groups hold the member's projects, and which hold other people's, at any depth. */
function groupHolders(runtime: OrcaRuntimeService, member: SessionReach) {
  const parentOf = new Map(
    runtime.listProjectGroups().map(({ id, parentGroupId }) => [id, parentGroupId])
  )
  const withParents = (groupId: string): Set<string> => {
    const found = new Set<string>()
    let id: string | null | undefined = groupId
    while (id && !found.has(id)) {
      found.add(id)
      id = parentOf.get(id)
    }
    return found
  }
  const theirs = new Set<string>()
  const others = new Set<string>()
  for (const [project, group] of [
    ...runtime.listRepos().map((repo) => [repo.id, repo.projectGroupId] as const),
    ...runtime
      .listFolderWorkspaces()
      .map((workspace) => [`folder:${workspace.id}`, workspace.projectGroupId] as const)
  ]) {
    withParents(group ?? '').forEach((id) => (member.has(project) ? theirs : others).add(id))
  }
  return {
    others,
    /** Empty ones and the shared home of chats without a project are everyone's. */
    isClosed: (id: string): boolean =>
      !theirs.has(id) &&
      !isThreadHomeRequestOrGroup(id) &&
      [...withParents(id)].some((group) => others.has(group))
  }
}

const GROUP: Rule = {
  refuses: ({ groupId, parentGroupId, mutations }, runtime, member) => {
    const { isClosed } = groupHolders(runtime, member)
    return [groupId, parentGroupId, ...rows(mutations).map((change) => change.groupId)].some(
      (id) => typeof id === 'string' && isClosed(id)
    )
      ? NOT_YOUR_GROUP
      : undefined
  }
}

const SETUP: Rule = {
  refuses: ({ setupId, hostId }, runtime, member) => {
    const named = runtime
      .listVisibleProjectHostSetups()
      .filter((setup) => setup.id === setupId && (!hostId || setup.hostId === hostId))
    return named.length > 0 && named.every((setup) => member.has(setup.repoId))
      ? undefined
      : NOT_YOURS
  }
}

/** A call that types into a session, splits or restarts it, named by its terminal or pane. */
const driving = (handleOf: (params: Row, runtime: OrcaRuntimeService) => unknown): Rule => ({
  refuses: (params, runtime, member) => {
    const handle = text(handleOf(params, runtime))
    return !handle || ['owner', 'control'].includes(member.terminal(handle) ?? '')
      ? undefined
      : TEAM_OTHERS_SESSION
  }
})
const REUSES_TERMINAL = driving((params) => row(params.reuseTerminal).handle)
const drivingPane = (paneOf: (params: Row) => unknown): Rule =>
  driving((params, runtime) => {
    const paneKey = text(paneOf(params))
    return paneKey && runtime.getTerminalHandleForPaneKey(paneKey)
  })

/** The entries whose workspace, and the one it was started from, are the member's. */
const theirEntries = (entries: unknown, member: SessionReach, parent = ''): unknown =>
  isRow(entries)
    ? Object.fromEntries(
        Object.entries(entries).filter(([key, entry]) => {
          const from = text(row(entry)[parent])
          return member.has(projectOf(key)) && (from === undefined || member.has(projectOf(from)))
        })
      )
    : entries

const WORKSPACE_ROWS: Rule = {
  keeps: (result, _runtime, member) => withoutOtherProjects(result, member)
}

const isTheirPort = ({ owner }: Row, member: SessionReach): boolean =>
  isRow(owner) && member.has(projectOf(text(owner.worktreeId)))
const PORTS: Rule = {
  keeps: (result, _runtime, member) => ({
    ...result,
    ports: rows(result.ports).filter((port) => !isRow(port.owner) || isTheirPort(port, member))
  })
}

const RULES: Readonly<Record<string, Rule>> = {
  'webhooks.list': {
    keeps: (result, runtime, member) => ({
      ...result,
      hooks: rows(result.hooks).filter(({ hookId }) => ownsWebhook(hookId, runtime, member))
    })
  },
  'projectGroup.list': {
    keeps: (result, runtime, member) => {
      const { isClosed } = groupHolders(runtime, member)
      return { ...result, groups: rows(result.groups).filter(({ id }) => !isClosed(String(id))) }
    }
  },
  'projectGroup.delete': {
    // Its folder workspaces are deleted with it, so one that also holds other people's projects stays.
    refuses: ({ groupId }, runtime, member) =>
      groupHolders(runtime, member).others.has(String(groupId)) ? NOT_YOUR_GROUP : undefined
  },
  'projectHostSetup.update': SETUP,
  'projectHostSetup.delete': SETUP,
  'worktree.lineageList': {
    keeps: ({ lineage, workspaceLineage, crossStoreLineage, ...result }, _runtime, member) => ({
      ...result,
      lineage: theirEntries(lineage, member, 'parentWorktreeId'),
      workspaceLineage: theirEntries(workspaceLineage, member, 'parentWorkspaceKey'),
      crossStoreLineage: theirEntries(crossStoreLineage, member)
    })
  },
  // Tabs of the servers this computer is itself connected to: its owner's.
  'layout.getRemoteSnapshots': { keeps: (result) => ({ ...result, snapshots: {} }) },
  // Without a workspace it searches those of every project.
  'reference.find': {
    keeps: (result, _runtime, member) => ({
      ...result,
      matches: rows(result.matches).filter(({ workspace }) =>
        member.has(projectOf(text(row(workspace).id)))
      )
    })
  },
  'diagnostics.memory': WORKSPACE_ROWS,
  'workspaceCleanup.report': WORKSPACE_ROWS,
  // The app asks this on its own to offer deleting them, which is for the owner and admins.
  'workspaceCleanup.oldOrcaChats': { keeps: () => null },
  // Its workspace only says on which computer to look, and there it looks at every project.
  'workspacePorts.scan': PORTS,
  'workspacePorts.scanHost': PORTS,
  'workspacePorts.killHost': {
    refuses: async ({ worktree, pid, port }, runtime, member) => {
      const { ports } = await runtime.scanWorkspacePortsOnHost(String(worktree))
      return ports.some(
        (found) => found.pid === pid && found.port === port && isTheirPort(row(found), member)
      )
        ? undefined
        : NOT_YOURS
    }
  },
  'workspacePorts.kill': {
    refuses: ({ repoId }) => (repoId ? undefined : 'Name the project whose port to stop.')
  },
  // The chats an update would stop, by title.
  'updater.restartImpact': {
    keeps: (result, _runtime, member) => ({
      ...result,
      chats: rows(result.chats).filter(({ worktreeId }) => member.has(projectOf(text(worktreeId))))
    })
  },
  // Which set-up scripts may run without asking, in every project. The call made for that is an admin's.
  'ui.set': {
    refuses: ({ trustedOrcaHooks }) =>
      trustedOrcaHooks === undefined ? undefined : 'Only team admins can approve set-up scripts.'
  },
  'agent.launch': REUSES_TERMINAL,
  'agent.launchReplay': REUSES_TERMINAL,
  // A chat that goes on with the conversation in a terminal.
  'agentSession.create': drivingPane(({ resumeFrom }) => row(row(resumeFrom).cliSource).paneKey),
  'terminal.recoverPane': drivingPane(({ paneKey }) => paneKey),
  'terminal.split': drivingPane(({ pane }) =>
    isRow(pane) ? `${text(pane.tabId)}:${text(pane.leafId)}` : undefined
  ),
  'terminal.agentId': {
    refuses: ({ paneKey }, runtime, member) => {
      const handle = runtime.getTerminalHandleForPaneKey(String(paneKey))
      return handle && member.terminal(handle) === null ? TEAM_OTHERS_SESSION : undefined
    }
  },
  'terminal.resolvePane': {
    // The pane's own project counts: the caller need not name one. The name it answers with opens nothing.
    keeps: (result, _runtime, member) => {
      const worktreeId = text(row(result.terminal).worktreeId)
      if (worktreeId !== undefined && !member.has(projectOf(worktreeId))) {
        throw new Error('terminal_not_found')
      }
      return result
    }
  }
}

function ruleFor(method: string): Rule | undefined {
  return (
    RULES[method] ??
    (method.startsWith('webhooks.')
      ? WEBHOOK
      : method.startsWith('projectGroup.')
        ? GROUP
        : undefined)
  )
}

/** The call as a member runs it; one without a rule here is unchanged. */
export function withServerWideCalls<M extends RpcMethod | RpcStreamingMethod>(
  method: M,
  member: SessionReach
): M {
  const rule = ruleFor(method.name)
  if (!rule) {
    return method
  }
  const handler: RpcStreamingMethod['handler'] = async (params, context, emit) => {
    const { runtime } = context
    const refusal = await rule.refuses?.(row(params), runtime, member)
    if (refusal) {
      throw new TeamAdminError('forbidden', refusal)
    }
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: a unary handler ignores the extra argument.
    const run = method.handler as RpcStreamingMethod['handler']
    const result: unknown = await run(params, context, emit)
    const kept = rule.keeps && isRow(result) ? rule.keeps(result, runtime, member) : result
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the method's own result with less in it.
    return kept as undefined
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only the handler is replaced, with one of the same signature.
  return { ...method, handler } as M
}
