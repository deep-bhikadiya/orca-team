// Orca Team: calls that Orca answers for the whole server, or that name a webhook, group, setup, port or pane
// without saying whose project it is in. A member gets what is about their projects; the rest is refused.
import { chatPaneKeySessionId } from '../../../shared/agent-session/view/chat-pane-address'
import { BROWSER_NETWORK_TUNNEL_RUNTIME_CAPABILITY } from '../../../shared/browser/runtime/browser-runtime-capabilities'
import { isThreadHomeRequestOrGroup } from '../../../shared/folder-workspaces/thread-home'
import { TEAM_OTHERS_SESSION } from '../../../shared/team/team-records'
import {
  githubRepoIdentityKey,
  repoUpstreamIdentityKey
} from '#shared/github/repositories/repository-identity-key'
import type { Repo } from '#shared/repository/repo-types'
import { resolveGitHubApiRepositoryCandidates } from '../../github/repositories/github-api-repository'
import type { OrcaRuntimeService } from '../../runtime/orca-runtime'
import type { RpcMethod, RpcStreamingMethod } from '../../runtime/rpc/core'
import { TeamAdminError } from '../admin/team-admin-service'
import { botHomeProject } from '../bots/team-bot-people'
import { activeTeamDirectory } from './team-directory'
import { endsAnothersSession, workspacesInUse } from './team-ended-sessions'
import {
  GITHUB_CALL,
  isGitHubRepository,
  namedInCall,
  namesOtherProject
} from './team-named-projects'
import { terminalOfPane } from './team-pane-person'
import { projectOfAutomation, projectOfWorkspaceKey, projectOfWorktree } from './team-project-ids'
import { withoutOtherProjects, type SessionReach } from './team-session-content'
import type { TerminalReach } from './team-terminal-scope'

type Row = Record<string, unknown>
const isRow = (value: unknown): value is Row =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const row = (value: unknown): Row => (isRow(value) ? value : {})
const rows = (value: unknown): Row[] => (Array.isArray(value) ? value.filter(isRow) : [])
const text = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined)

type Reach = SessionReach & Pick<TerminalReach, 'isAnothers'>

type Rule = {
  /** What the member gets in place of the call, which is not made. */
  answers?: Row
  /** The call with only that in it which the server can check. */
  asks?: (params: Row, runtime: OrcaRuntimeService) => Row | Promise<Row>
  /** Why the member may not make this call. */
  refuses?: (
    params: Row,
    runtime: OrcaRuntimeService,
    member: Reach
  ) => string | undefined | Promise<string | undefined>
  /** The part of the answer that is about their projects. */
  keeps?: (result: Row, runtime: OrcaRuntimeService, member: SessionReach) => unknown
  /** The same for an answer that is a bare list: whether an entry is about their projects. */
  keepsRow?: (entry: Row, member: SessionReach) => boolean
}

const NOT_YOURS = 'You do not have access to that project. Ask a team admin to add you.'
const NOT_YOUR_GROUP =
  'This group holds projects you do not have. Ask a team admin to change it for you.'

const projectOf = (id: string | undefined): string | undefined =>
  projectOfWorkspaceKey(id) ?? projectOfWorktree(id)

/** A webhook starts an automation, so it is in that automation's project. */
function ownsWebhook(hookId: unknown, runtime: OrcaRuntimeService, member: SessionReach): boolean {
  const service = runtime.parts.commands.automations.getWebhooks()
  // Without webhooks here the call says so itself, as it does for one that is gone.
  return !service || member.has(projectOfAutomation(service.automationOf(String(hookId))))
}

const WEBHOOK: Rule = {
  refuses: ({ hookId }, runtime, member) =>
    ownsWebhook(hookId, runtime, member) ? undefined : NOT_YOURS
}

/** The project's repository on GitHub, and the one it was forked from, whether or not the clone names that. */
async function repositoriesOnGitHub(project: Repo): Promise<ReadonlySet<string | null>> {
  const { candidates, headRepo } = await resolveGitHubApiRepositoryCandidates(
    project.path,
    project.connectionId
  ).catch(() => ({ candidates: [], headRepo: null }))
  return new Set([
    ...candidates.map(githubRepoIdentityKey),
    repoUpstreamIdentityKey(project, headRepo && githubRepoIdentityKey(headRepo))
  ])
}

/** A call may reach the GitHub repositories of the project it names, and of no other: it would do so with the
 *  project's sign-in. An image for a comment can name only the repository, which any of their projects may have. */
const ON_GITHUB: Rule = {
  refuses: async (params, runtime, member) => {
    const { target } = params
    const asked = [params, row(target)]
      .flatMap((part) => Object.entries(part))
      .flatMap(([field, value]) => (isGitHubRepository(field, value) ? [value] : []))
      .map(({ owner, repo, host }) =>
        githubRepoIdentityKey({ owner: String(owner), repo: String(repo), host: text(host) })
      )
    if (asked.length === 0) {
      return undefined
    }
    const isNamed = isGitHubRepository('target', target)
      ? (project: Repo) => member.has(project.id)
      : ({ id }: Repo) => id === text(params.repo ?? row(target).repo)?.replace(/^id:/, '')
    for (const project of runtime.parts.catalog.listRepos().filter(isNamed)) {
      const own = await repositoriesOnGitHub(project)
      if (asked.every((repository) => own.has(repository))) {
        return undefined
      }
    }
    return 'That is not the GitHub repository of this project.'
  }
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
  const directory = activeTeamDirectory()
  const theirs = new Set<string>()
  const others = new Set<string>()
  const folders: { project: string; groups: Set<string> }[] = []
  for (const [project, group] of [
    ...runtime.parts.catalog.listRepos().map((repo) => [repo.id, repo.projectGroupId] as const),
    ...runtime
      .listFolderWorkspaces()
      .map((workspace) => [`folder:${workspace.id}`, workspace.projectGroupId] as const)
  ]) {
    if (directory?.isBotHome(project)) {
      // Everyone's bots live in one hidden group: nobody's to change, and no sign of projects above it.
      others.add(group ?? '')
      continue
    }
    const groups = withParents(group ?? '')
    groups.forEach((id) => (member.has(project) ? theirs : others).add(id))
    folders.push(...(project.startsWith('folder:') ? [{ project, groups }] : []))
  }
  return {
    others,
    foldersIn: (id: string): string[] =>
      folders.filter(({ groups }) => groups.has(id)).map(({ project }) => project),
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

const setupsNamed = ({ setupId, hostId }: Row, runtime: OrcaRuntimeService) =>
  runtime
    .listVisibleProjectHostSetups()
    .filter((setup) => setup.id === setupId && (!hostId || setup.hostId === hostId))

const SETUP: Rule = {
  refuses: (params, runtime, member) => {
    const named = setupsNamed(params, runtime)
    return named.length > 0 && named.every((setup) => member.has(setup.repoId))
      ? undefined
      : NOT_YOURS
  }
}

/** Calls that delete these projects, with the sessions in them, by another name than the project's. */
const deleting = (
  first: Rule,
  projectsIn: (params: Row, runtime: OrcaRuntimeService, member: SessionReach) => string[]
): Rule => ({
  refuses: async (params, runtime, member) => {
    const refusal = await first.refuses?.(params, runtime, member)
    if (refusal) {
      return refusal
    }
    const projects = projectsIn(params, runtime, member)
    return projects.length > 0 &&
      (await endsAnothersSession({ tabs: [], panes: [], projects }, runtime, member))
      ? TEAM_OTHERS_SESSION
      : undefined
  }
})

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
    return paneKey && terminalOfPane(paneKey, runtime)
  })

/** A phone is everyone's to stop. The tabs that showed it belong to their projects, and closing one is a call of
 *  its own. */
const KEEPS_PHONE_TABS: Rule = { asks: ({ closeTab: _everyones, ...params }) => params }

const SNOOZED_PANE = drivingPane(({ paneKey }) => paneKey)
/** Everyone who hears of a session, and of the workers it names, stops hearing of them. So it is for those who
 *  may work in each. */
const SNOOZE: Rule = {
  refuses: async ({ paneKey, snooze }, runtime, member) => {
    const workers = rows(row(snooze).workerPrompts).map(({ pane }) => pane)
    for (const pane of [paneKey, ...workers]) {
      const sessionId = chatPaneKeySessionId(String(pane))
      const chat = sessionId && namedInCall('notifications.setThreadSnooze', { sessionId })
      const refusal = chat
        ? (await namesOtherProject(chat, runtime, member)) && NOT_YOURS
        : await SNOOZED_PANE.refuses?.({ paneKey: pane }, runtime, member)
      if (refusal) {
        return refusal
      }
    }
    return undefined
  }
}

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

const SECRET_NAME = /KEY|TOKEN|SECRET|PASSWORD|CREDENTIAL|AUTH/i

const RULES: Readonly<Record<string, Rule>> = {
  // A desktop app that hears of the browser tunnel draws pages itself and loads them over it, which is for the
  // owner and admins. Port forwarding stays named: the app looks for it before it leads a member to the previews.
  'status.get': {
    keeps: ({ capabilities, ...status }) =>
      Array.isArray(capabilities)
        ? {
            ...status,
            capabilities: capabilities.filter(
              (name) => name !== BROWSER_NETWORK_TUNNEL_RUNTIME_CAPABILITY
            )
          }
        : status
  },
  // The terminals that programs of an older version restored, with their folders and command lines.
  'runtime.automaticWork.status': {
    keeps: ({ automaticWork, ...result }) => {
      const { legacyRestores: _everyones, ...work } = row(automaticWork)
      return { ...result, automaticWork: isRow(automaticWork) ? work : automaticWork }
    }
  },
  // Only the owner and admins can update the server's agents, so nobody else is offered it.
  'agentCliUpdate.check': { keeps: (result) => ({ ...result, updates: [] }) },
  // It names every bot that an admin connected to Google, with its accounts.
  'google.status': {
    keeps: (result, runtime, member) => {
      const own = runtime.parts.bots.records.list().filter((bot) => member.has(botHomeProject(bot)))
      return {
        ...result,
        bots: rows(result.bots).filter(({ id }) => own.some((bot) => bot.id === id))
      }
    }
  },
  // What each session and project used, and the switch that turns the counting on. Sums say nothing about either.
  'usage.call': {
    refuses: ({ method }) =>
      /:(?:getScanState|getDaily|getApiSpend)$/.test(String(method))
        ? undefined
        : 'Only team admins can see usage by project and session.'
  },
  // An agent's own variables can hold a key to one of the team's subscriptions, which are for chats only.
  'settings.get': {
    keeps: ({ agentDefaultEnv, ...settings }) => ({
      ...settings,
      agentDefaultEnv: Object.fromEntries(
        Object.entries(row(agentDefaultEnv)).map(([agent, env]) => [
          agent,
          Object.fromEntries(Object.entries(row(env)).filter(([name]) => !SECRET_NAME.test(name)))
        ])
      )
    })
  },
  'settings.getTerminalQuickCommands': {
    keeps: (result, _runtime, member) => ({
      ...result,
      terminalQuickCommands: rows(result.terminalQuickCommands).filter(
        ({ scope }) => row(scope).type !== 'repo' || member.has(text(row(scope).repoId))
      )
    })
  },
  'skills.listManagedInstalls': {
    keepsRow: ({ scope, destination }, member) => {
      const { worktreeId, folderWorkspaceId } = row(destination)
      const folder = text(folderWorkspaceId)
      return (
        scope === 'global' || member.has(folder ? `folder:${folder}` : projectOf(text(worktreeId)))
      )
    }
  },
  // A shared agent can have skills of any project: for the others it says what it says for one that is gone.
  'bots.skillProjects.scan': {
    keeps: (result, _runtime, member) => ({
      ...result,
      projects: rows(result.projects).map((project) =>
        member.has(text(project.repoId))
          ? project
          : {
              repoId: project.repoId,
              name: project.repoId,
              status: 'missing',
              skillsDir: null,
              skills: []
            }
      )
    })
  },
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
  // Its folder workspaces are deleted with it. The projects in it stay.
  'projectGroup.delete': deleting(
    {
      refuses: ({ groupId }, runtime, member) =>
        groupHolders(runtime, member).others.has(String(groupId)) ? NOT_YOUR_GROUP : undefined
    },
    ({ groupId }, runtime, member) => groupHolders(runtime, member).foldersIn(String(groupId))
  ),
  'projectHostSetup.update': SETUP,
  // A project's set-up on this server is the project itself.
  'projectHostSetup.delete': deleting(SETUP, (params, runtime) =>
    setupsNamed(params, runtime).map(({ repoId }) => repoId)
  ),
  // For workspaces that are gone from the disk. Orca takes the caller's word for which, and stops everything below
  // their paths.
  'worktree.teardownMissingTerminals': {
    asks: async ({ worktreeIds, ...params }, runtime) => {
      const inUse = await workspacesInUse(runtime)
      const known = Array.isArray(worktreeIds) ? worktreeIds.filter((id) => inUse.has(id)) : []
      return { ...params, worktreeIds: known }
    }
  },
  'worktree.lineageList': {
    keeps: ({ lineage, workspaceLineage, crossStoreLineage, ...result }, _runtime, member) => ({
      ...result,
      lineage: theirEntries(lineage, member, 'parentWorktreeId'),
      workspaceLineage: theirEntries(workspaceLineage, member, 'parentWorkspaceKey'),
      crossStoreLineage: theirEntries(crossStoreLineage, member)
    })
  },
  // The other servers this one is connected to, and the projects on them. Listing them also starts watching them.
  'mobileRelay.hosts.list': { answers: { hosts: [] } },
  'mobileRelay.projectSections': { answers: { catalog: null } },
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
  // Without a workspace they list, or close, the phone tabs of every project.
  'emulator.list': WORKSPACE_ROWS,
  'emulator.listTabs': WORKSPACE_ROWS,
  'emulator.closeTab': {
    refuses: ({ worktree }) => (worktree ? undefined : 'Name the workspace whose tab to close.')
  },
  'emulator.kill': KEEPS_PHONE_TABS,
  'emulator.shutdown': KEEPS_PHONE_TABS,
  'notifications.setThreadSnooze': SNOOZE,
  'workspaceCleanup.report': WORKSPACE_ROWS,
  // The app asks this on its own to offer deleting them, which is for the owner and admins.
  'workspaceCleanup.oldOrcaChats': { keeps: () => null },
  // Its workspace only says on which computer to look, and there it looks at every project.
  'workspacePorts.scan': PORTS,
  'workspacePorts.scanHost': PORTS,
  'workspacePorts.killHost': {
    refuses: async ({ worktree, pid, port }, runtime, member) => {
      const { workspacePorts } = runtime.parts.commands
      const { ports } = await workspacePorts.scanOnHost(String(worktree))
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
      const handle = terminalOfPane(String(paneKey), runtime)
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
        : GITHUB_CALL.test(method)
          ? ON_GITHUB
          : undefined)
  )
}

/** The call as a member runs it; one without a rule here is unchanged. */
export function withServerWideCalls<M extends RpcMethod | RpcStreamingMethod>(
  method: M,
  member: Reach
): M {
  const rule = ruleFor(method.name)
  if (!rule) {
    return method
  }
  const handler: RpcStreamingMethod['handler'] = async (params, context, emit) => {
    if (rule.answers) {
      // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the method's own answer when there is nothing to list.
      return rule.answers as unknown as undefined
    }
    const { runtime } = context
    const refusal = await rule.refuses?.(row(params), runtime, member)
    if (refusal) {
      throw new TeamAdminError('forbidden', refusal)
    }
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: a unary handler ignores the extra argument.
    const run = method.handler as RpcStreamingMethod['handler']
    const asked = rule.asks ? await rule.asks(row(params), runtime) : params
    const result: unknown = await run(asked, context, emit)
    const { keeps, keepsRow } = rule
    const kept =
      keepsRow && Array.isArray(result)
        ? rows(result).filter((entry) => keepsRow(entry, member))
        : keeps && isRow(result)
          ? keeps(result, runtime, member)
          : result
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the method's own result with less in it.
    return kept as undefined
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only the handler is replaced, with one of the same signature.
  return { ...method, handler } as M
}
