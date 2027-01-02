// Calls that Orca answers for the whole server, made by members through Orca's own dispatcher and handlers.
// Mia has the project `login`, Ben has `billing`.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { chatPaneKey } from '../../../shared/agent-session/view/chat-pane-address'
import type * as GitHubRepositories from '../../github/repositories/github-api-repository'
import type { OrcaRuntimeService } from '../../runtime/orca-runtime'
import { eraseRpcMethods } from '../../runtime/rpc/core'
import { RpcDispatcher } from '../../runtime/rpc/dispatcher'
import { loadAllRpcMethods } from '../../runtime/rpc/methods/rpc-method-registry'
import { noClientBrowserPages } from '../../runtime/rpc/testing/no-client-browser-pages.test-fixtures'
import { callFrom, signInTeam, type Person } from '../attribution/signed-in-team.test-support'
import { setActiveTeamDirectory } from './team-directory'

/** Git's remotes, without a clone to read them from: each names the project's own repository and no other. */
vi.mock('../../github/repositories/github-api-repository', async (original) => ({
  ...(await original<typeof GitHubRepositories>()),
  resolveGitHubApiRepositoryCandidates: async (path: string) => {
    const own = { owner: 'team', repo: path.split('/').at(-1)! }
    return { candidates: [own], headRepo: own }
  }
}))

const ALL_RPC_METHODS = await loadAllRpcMethods()

const LOGIN = 'login::/work/login'
const BILLING = 'billing::/work/billing'
const LOGIN_HOOK = 'wh_aaaaaaaaaaaaaaaa'
const BILLING_HOOK = 'wh_bbbbbbbbbbbbbbbb'
/** A pane with a terminal of each of them. */
const PANES = {
  mia: 'tab-mia:33333333-3333-4333-8333-333333333333',
  ben: 'tab-ben:55555555-5555-4555-8555-555555555555'
}
const CHATS: Record<string, string> = { 'login-chat': LOGIN, 'billing-chat': BILLING }

/** What was really done on the server. */
let done: string[]
const doing =
  (what: string) =>
  async (id: unknown): Promise<object> => {
    done.push(`${what} ${typeof id === 'string' ? id : JSON.stringify(id)}`)
    return { changed: true }
  }

function serverOf() {
  const webhooks = {
    automationOf: (hookId: string) => ({
      projectId: hookId === LOGIN_HOOK ? 'login' : 'billing'
    }),
    list: async () => [{ hookId: LOGIN_HOOK }, { hookId: BILLING_HOOK }],
    card: doing('show'),
    reveal: doing('reveal'),
    rotate: doing('rotate'),
    delete: doing('delete')
  }
  const groups = [
    { id: 'web', parentGroupId: null },
    { id: 'finance', parentGroupId: null },
    { id: 'invoices', parentGroupId: 'finance' },
    { id: 'both', parentGroupId: null },
    { id: 'empty', parentGroupId: null }
  ]
  const catalog = {
    listRepos: () => [
      {
        id: 'login',
        projectGroupId: 'web',
        path: '/work/login',
        upstream: { owner: 'upstream', repo: 'login' }
      },
      { id: 'billing', projectGroupId: 'finance', path: '/work/billing' },
      { id: 'ideas', projectGroupId: 'both' }
    ],
    listCrossStoreLineage: () => ({ [LOGIN]: { comment: 'a' }, [BILLING]: { comment: 'b' } }),
    findWorkspaceReferences: async () => ({
      matches: [{ workspace: { id: LOGIN } }, { workspace: { id: BILLING } }]
    })
  }
  const projects = {
    listWorktreeLineage: async () => ({
      'login::/work/fix': { parentWorktreeId: LOGIN },
      'login::/work/copy': { parentWorktreeId: BILLING },
      'billing::/work/fix': { parentWorktreeId: BILLING }
    }),
    listWorkspaceLineage: async () => ({
      'folder:notes': { parentWorkspaceKey: `worktree:${LOGIN}` },
      'folder:taxes': { parentWorkspaceKey: `worktree:${BILLING}` }
    })
  }
  const workspacePorts = {
    scan: async () => ({
      ports: [
        { port: 3000, owner: { worktreeId: LOGIN } },
        { port: 4000, owner: { worktreeId: BILLING } },
        { port: 5432 }
      ]
    }),
    scanOnHost: async () => ({
      ports: [
        { pid: 3, port: 3000, owner: { worktreeId: LOGIN } },
        { pid: 4, port: 4000, owner: { worktreeId: BILLING } }
      ]
    }),
    kill: doing('stop port'),
    killOnHost: doing('stop port')
  }
  return {
    listFolderWorkspaces: () => [
      { id: 'notes', projectGroupId: 'both' },
      { id: 'taxes', projectGroupId: 'both' }
    ],
    listProjectGroups: () => groups,
    listVisibleProjectGroups: () => groups,
    updateProjectGroup: doing('rename group'),
    updateProjectGroups: doing('move groups'),
    deleteProjectGroup: doing('delete group'),
    listVisibleProjectHostSetups: () => [
      { id: 'setup-login', hostId: 'local', repoId: 'login' },
      { id: 'setup-billing', hostId: 'local', repoId: 'billing' }
    ],
    deleteProjectHostSetup: doing('delete setup'),
    emulatorKill: doing('stop phone'),
    emulatorShutdown: doing('shut down phone'),
    parts: {
      bots: {
        records: {
          list: () => [
            { id: 'helper', folderWorkspaceId: 'notes' },
            { id: 'payroll', folderWorkspaceId: 'taxes' }
          ]
        }
      },
      browser: noClientBrowserPages,
      catalog,
      commands: {
        automations: { getWebhooks: () => webhooks },
        clientUi: { updateWithHookTrust: doing('approve') },
        getUIState: () => ({}),
        updateUIState: doing('save'),
        workspacePorts
      },
      host: {
        getRuntimeId: () => 'server',
        openAgentSessionRecordStore: async () => ({
          getConversation: (id: string) =>
            CHATS[id] ? { location: { workspaceId: CHATS[id] } } : null
        }),
        readStoreInstallationId: async () => 'server'
      },
      layout: { subscribeWorkspaceLayouts: () => ({ snapshot: [], unsubscribe: () => {} }) },
      projects,
      queries: { listTerminals: async () => ({ terminals: running }) },
      records: {
        getTerminalHandleForPaneKey: (pane: string) =>
          pane === PANES.mia ? 'term_mia' : pane === PANES.ben ? 'term_ben' : null
      }
    }
  }
}

/** Answers whose own code needs a whole Orca around it. */
const PREPARED: Record<string, unknown> = {
  'workspaceCleanup.report': {
    running: false,
    runs: [{ id: 'run-1', rows: [{ worktreeId: LOGIN }, { worktreeId: BILLING }] }]
  },
  'workspaceCleanup.oldOrcaChats': { previewId: 'old', chats: 12 },
  'diagnostics.memory': {
    worktrees: [
      { worktreeId: LOGIN, repoId: 'login' },
      { worktreeId: BILLING, repoId: 'billing' }
    ]
  },
  'emulator.listTabs': {
    tabs: [
      { tabId: 'her-phone', worktreeId: LOGIN, title: 'Pixel' },
      { tabId: 'his-phone', worktreeId: BILLING, title: 'Pixel' }
    ]
  },
  'emulator.closeTab': { closedTabs: ['one'] },
  'emulator.list': {
    sessions: [
      { deviceUdid: 'phone-1', worktreeId: LOGIN },
      { deviceUdid: 'phone-2', worktreeId: BILLING }
    ]
  },
  'notifications.setThreadSnooze': { applied: true },
  'runtime.automaticWork.status': {
    automaticWork: { mode: 'paused', legacyRestores: [{ cwd: '/work/billing', command: 'claude' }] }
  },
  'usage.call': { totalTokens: 7 },
  'agentCliUpdate.check': {
    updates: [{ agent: 'claude', latestVersion: '2.0.0', runnable: true }],
    current: ['codex']
  },
  'github.mergePR': { ok: true },
  'github.submitPRReview': { ok: true },
  'github.uploadAttachment': { url: 'https://example.com/a.png' },
  'settings.getTerminalQuickCommands': {
    terminalQuickCommands: [
      { id: 'all', scope: { type: 'global' } },
      { id: 'hers', scope: { type: 'repo', repoId: 'login' } },
      { id: 'his', scope: { type: 'repo', repoId: 'billing' } }
    ]
  },
  'skills.listManagedInstalls': [
    { name: 'all', scope: 'global', destination: { scope: 'global' } },
    { name: 'hers', scope: 'workspace', destination: { worktreeId: LOGIN } },
    { name: 'her-notes', scope: 'workspace', destination: { folderWorkspaceId: 'notes' } },
    { name: 'his', scope: 'workspace', destination: { worktreeId: BILLING } },
    { name: 'his-taxes', scope: 'workspace', destination: { folderWorkspaceId: 'taxes' } }
  ],
  'bots.skillProjects.scan': {
    projects: ['login', 'billing'].map((repoId) => ({
      repoId,
      name: `Our ${repoId}`,
      status: 'local',
      skillsDir: `/work/${repoId}/skills`,
      skills: [{ name: 'deploy', description: null }]
    }))
  },
  'google.status': {
    bots: [
      { id: 'helper', name: 'Helper' },
      { id: 'payroll', name: 'Payroll', accounts: ['ben@example.com'] }
    ]
  },
  'layout.getRemoteSnapshots': { snapshots: { 'another-server': { workspaces: [] } } },
  'mobileRelay.hosts.list': { hosts: [{ hostId: 'runtime:home', label: 'At home' }] },
  'mobileRelay.projectSections': { catalog: { repos: [{ id: 'billing' }] } },
  'updater.restartImpact': {
    chats: [
      { title: 'Fix the login', worktreeId: LOGIN },
      { title: 'Raise the prices', worktreeId: BILLING }
    ],
    terminalPtyIds: []
  }
}

let dispatcher: RpcDispatcher
let running: { handle: string; worktreeId: string }[]
beforeEach(() => {
  done = []
  running = []
  signInTeam({ projects: { mia: ['login', 'folder:notes'], ben: ['billing', 'folder:taxes'] } })
  dispatcher = new RpcDispatcher({
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: what these calls read of the server.
    runtime: serverOf() as unknown as OrcaRuntimeService,
    methods: eraseRpcMethods(ALL_RPC_METHODS).map((method) =>
      method.name in PREPARED ? { ...method, handler: async () => PREPARED[method.name] } : method
    )
  })
})
afterEach(() => {
  setActiveTeamDirectory(null)
  vi.restoreAllMocks()
})

/** The answer the person gets, or the words they are refused with. */
async function call(person: Person, method: string, params?: object): Promise<unknown> {
  const answer = await dispatcher.dispatch(
    { id: '1', authToken: '', method, ...(params ? { params } : {}) },
    callFrom(person)
  )
  return answer.ok ? answer.result : answer.error.message
}
const mia = (method: string, params?: object) => call('mia', method, params)
const NOT_HERS = 'You do not have access to that project. Ask a team admin to add you.'

it('a member sees, reads and changes only the webhooks of their projects', async () => {
  expect(await mia('webhooks.list', { botId: 'helper' })).toEqual({
    hooks: [{ hookId: LOGIN_HOOK }]
  })
  const bens = { hookId: BILLING_HOOK, operationId: 'operation-1', stopNow: true }
  for (const method of ['webhooks.card', 'webhooks.reveal', 'webhooks.rotate', 'webhooks.delete']) {
    expect(await mia(method, bens), method).toBe(NOT_HERS)
  }
  expect(done).toEqual([])
  await mia('webhooks.reveal', { hookId: LOGIN_HOOK })
  await call('sam', 'webhooks.reveal', { hookId: BILLING_HOOK })
  expect(done).toEqual([`reveal ${LOGIN_HOOK}`, `reveal ${BILLING_HOOK}`])
})

it("a member isn't told which bots of others use Google, and as whom", async () => {
  expect(await mia('google.status')).toEqual({ bots: [{ id: 'helper', name: 'Helper' }] })
})

it('a member sees and changes only project groups that hold their own projects or none', async () => {
  const shown = async (person: Person) => {
    const { groups } = Object(await call(person, 'projectGroup.list'))
    return groups.map((group: { id: string }) => group.id)
  }
  expect(await shown('mia')).toEqual(['web', 'both', 'empty'])
  expect(await shown('ben')).toEqual(['finance', 'invoices', 'both', 'empty'])
  expect(await shown('olivia')).toHaveLength(5)

  const refused =
    'This group holds projects you do not have. Ask a team admin to change it for you.'
  const updates = { name: 'Mine' }
  expect(await mia('projectGroup.update', { groupId: 'finance', updates })).toBe(refused)
  expect(
    await mia('projectGroup.updateMany', { mutations: [{ groupId: 'finance', updates }] })
  ).toBe(refused)
  // Its folder workspaces go with it, and one of them is Ben's.
  expect(await mia('projectGroup.delete', { groupId: 'both' })).toBe(refused)
  expect(done).toEqual([])
  await mia('projectGroup.update', { groupId: 'both', updates })
  await mia('projectGroup.delete', { groupId: 'web' })
  expect(done).toEqual(['rename group both', 'delete group web'])
})

it("a member can not delete a group whose folder has a colleague's session in it", async () => {
  signInTeam({
    projects: { mia: ['folder:notes', 'folder:taxes', 'ideas'], ben: ['folder:notes', 'ideas'] },
    terminals: { term_ben: 'ben', term_mia: 'mia' }
  })
  const drop = () => mia('projectGroup.delete', { groupId: 'both' })
  running = [{ handle: 'term_ben', worktreeId: 'folder:notes' }]
  expect(await drop()).toBe("This is another person's session. Ask a team admin for access.")
  expect(done).toEqual([])
  // A project in a group stays when the group goes, and so do the sessions in it.
  running = [
    { handle: 'term_mia', worktreeId: 'folder:notes' },
    { handle: 'term_ben', worktreeId: 'ideas::/work/ideas' }
  ]
  await drop()
  expect(done).toEqual(['delete group both'])
})

it('a member can remove only the set-ups of their projects on other computers', async () => {
  expect(await mia('projectHostSetup.delete', { setupId: 'setup-billing' })).toBe(NOT_HERS)
  expect(await mia('projectHostSetup.delete', { setupId: 'unknown' })).toBe(NOT_HERS)
  expect(done).toEqual([])
  // Her project goes with it, and so would a colleague's session there.
  signInTeam({ projects: { mia: ['login'] }, terminals: { term_ben: 'ben' } })
  const drop = () => mia('projectHostSetup.delete', { setupId: 'setup-login' })
  running = [{ handle: 'term_ben', worktreeId: LOGIN }]
  expect(await drop()).toBe("This is another person's session. Ask a team admin for access.")
  expect(done).toEqual([])
  running = [{ handle: 'term_ben', worktreeId: BILLING }]
  await drop()
  expect(done).toEqual(['delete setup {"setupId":"setup-login"}'])
})

it('a member stops a port only by naming the project it is in', async () => {
  expect(await mia('workspacePorts.kill', { pid: 7, port: 4000 })).toBe(
    'Name the project whose port to stop.'
  )
  expect(await mia('workspacePorts.kill', { repoId: 'billing', pid: 7, port: 4000 })).toBe(NOT_HERS)
  expect(done).toEqual([])
  await mia('workspacePorts.kill', { repoId: 'login', pid: 7, port: 3000 })
  expect(done).toEqual(['stop port {"repoId":"login","pid":7,"port":3000}'])
})

it('a member stops a port of a workspace only when it is of their own project', async () => {
  // The workspace only says on which computer to look.
  const stop = (pid: number, port: number) =>
    mia('workspacePorts.killHost', {
      worktree: `id:${LOGIN}`,
      executionHostId: 'local',
      pid,
      port
    })
  expect(await stop(4, 4000)).toBe(NOT_HERS)
  // The number is hers, the program is not.
  expect(await stop(4, 3000)).toBe(NOT_HERS)
  expect(done).toEqual([])
  await stop(3, 3000)
  expect(done).toHaveLength(1)
})

it("a member sees no one else's usage, commands, skills or restored terminals", async () => {
  const usage = (person: Person, action: string) =>
    call(person, 'usage.call', { method: `claudeUsage:${action}`, params: {} })
  for (const action of ['getSnapshot', 'getBreakdown', 'getRecentSessions', 'setEnabled']) {
    expect(await usage('mia', action), action).toBe(
      'Only team admins can see usage by project and session.'
    )
    expect(await usage('sam', action), action).toEqual({ totalTokens: 7 })
  }
  expect(await usage('mia', 'getDaily')).toEqual({ totalTokens: 7 })

  expect(await mia('runtime.automaticWork.status')).toEqual({ automaticWork: { mode: 'paused' } })
  expect(await call('sam', 'runtime.automaticWork.status')).toEqual(
    PREPARED['runtime.automaticWork.status']
  )
  expect(await mia('settings.getTerminalQuickCommands')).toMatchObject({
    terminalQuickCommands: [{ id: 'all' }, { id: 'hers' }]
  })
  expect(await mia('skills.listManagedInstalls')).toMatchObject([
    { name: 'all' },
    { name: 'hers' },
    { name: 'her-notes' }
  ])
  // The list of an agent they share names both projects; hers is described, his is not.
  expect(await mia('bots.skillProjects.scan', { repoIds: ['login', 'billing'] })).toEqual({
    projects: [
      expect.objectContaining({ name: 'Our login', status: 'local' }),
      { repoId: 'billing', name: 'billing', status: 'missing', skillsDir: null, skills: [] }
    ]
  })
})

it("a member works on pull requests of their project's own repository on GitHub, and of no other", async () => {
  const merge = (repo: string, owner?: string, name = 'login') =>
    mia('github.mergePR', {
      repo,
      prNumber: 7,
      ...(owner ? { prRepo: { owner, repo: name } } : {})
    })
  for (const owner of ['Team', 'upstream', undefined]) {
    expect(await merge('login', owner), owner).toEqual({ ok: true })
  }
  const notIts = 'That is not the GitHub repository of this project.'
  expect(await merge('id:login', 'team', 'billing')).toBe(notIts)
  expect(await merge('login', 'someone')).toBe(notIts)
  expect(await merge('billing', 'team', 'billing')).toBe(NOT_HERS)
  const review = {
    prNumber: 7,
    reviewEvent: 'APPROVE',
    body: 'Good',
    prRepo: { owner: 'team', repo: 'login' }
  }
  expect(await mia('github.submitPRReview', { repo: 'login', ...review })).toEqual({ ok: true })

  // An image for a comment names the repository in its target, with or without the project.
  const upload = (target: object) =>
    mia('github.uploadAttachment', {
      uploadId: 'u1',
      fileName: 'a.png',
      contentType: 'image/png',
      target
    })
  const sent = { url: 'https://example.com/a.png' }
  const login = { owner: 'team', repo: 'login' }
  const billing = { owner: 'team', repo: 'billing' }
  const inProject = { kind: 'repo', repo: 'login', source: 'origin' }
  expect(await upload(inProject)).toEqual(sent)
  expect(await upload({ ...inProject, ownerRepo: login })).toEqual(sent)
  expect(await upload({ kind: 'slug', ...login })).toEqual(sent)
  expect(await upload({ ...inProject, ownerRepo: billing })).toBe(notIts)
  expect(await upload({ kind: 'slug', ...billing })).toBe(notIts)
  // Dressed up as a repository on GitHub, a project still counts as one.
  expect(await upload({ ...inProject, repo: 'billing', owner: 'team' })).toBe(NOT_HERS)
})

it('a member closes a phone tab only by naming a workspace of their project', async () => {
  const close = (params: object) => mia('emulator.closeTab', params)
  expect(await close({ tab: 'his-phone' })).toBe('Name the workspace whose tab to close.')
  expect(await close({ worktree: `id:${BILLING}`, tab: 'his-phone' })).toBe(NOT_HERS)
  expect(await close({ worktree: `id:${LOGIN}`, tab: 'her-phone' })).toEqual({
    closedTabs: ['one']
  })
})

it("a member stops a shared phone without closing the tabs of others' projects", async () => {
  const phone = { device: 'phone-1', closeTab: true }
  await mia('emulator.kill', phone)
  await mia('emulator.shutdown', phone)
  expect(done).toEqual(['stop phone {"device":"phone-1"}', 'shut down phone {"device":"phone-1"}'])
  await call('sam', 'emulator.kill', phone)
  expect(done.at(-1)).toBe('stop phone {"device":"phone-1","closeTab":true}')
})

it('a member silences only sessions they may work in, and only such workers with them', async () => {
  signInTeam({
    projects: { mia: ['login'], ben: ['login', 'billing'] },
    terminals: { term_mia: 'mia', term_ben: 'ben' }
  })
  const silence = (paneKey: string, worker?: string) =>
    mia('notifications.setThreadSnooze', {
      paneKey,
      revision: 1,
      snooze: {
        remainingMs: 1,
        agent: 'claude',
        sentAt: 0,
        ...(worker ? { workerPrompts: [{ pane: worker, dispatch: 'work-1', prompts: [] }] } : {})
      }
    })
  const applied = { applied: true }
  const bens = "This is another person's session. Ask a team admin for access."
  expect(await silence(PANES.mia)).toEqual(applied)
  expect(await silence(PANES.ben)).toBe(bens)
  expect(await silence(PANES.mia, PANES.ben)).toBe(bens)
  expect(await silence(chatPaneKey('login-chat'), PANES.mia)).toEqual(applied)
  expect(await silence(chatPaneKey('billing-chat'))).toBe(NOT_HERS)
  expect(await silence(PANES.mia, chatPaneKey('billing-chat'))).toBe(NOT_HERS)
})

it("asks about the owner's other servers only for the owner and admins", async () => {
  for (const method of ['runtimeEnvironment.unsavedFiles', 'runtimeEnvironment.reconnectWslHost']) {
    expect(await mia(method, { environmentId: 'another-server' })).toBe(
      `Only team admins can do this (${method}).`
    )
  }
})

it("only the owner and admins are offered updates of the server's agents", async () => {
  const check = (person: Person) => call(person, 'agentCliUpdate.check', {})
  expect(await check('mia')).toEqual({ updates: [], current: ['codex'] })
  expect(await check('sam')).toEqual(PREPARED['agentCliUpdate.check'])
})

it('only the owner and admins approve set-up scripts that may run without asking', async () => {
  const trustedOrcaHooks = { billing: { all: { approvedAt: 1 } } }
  expect(await mia('ui.set', { trustedOrcaHooks })).toBe(
    'Only team admins can approve set-up scripts.'
  )
  expect(await mia('ui.set', { trustedOrcaHooks: {} })).toContain('Only team admins')
  expect(done).toEqual([])
  await mia('ui.set', { sidebarWidth: 300 })
  await call('sam', 'ui.set', { trustedOrcaHooks })
  expect(done).toEqual(['save {"sidebarWidth":300}', expect.stringContaining('approve ')])
})

it.each([
  [
    'worktree.lineageList',
    undefined,
    {
      lineage: { 'login::/work/fix': { parentWorktreeId: LOGIN } },
      workspaceLineage: { 'folder:notes': { parentWorkspaceKey: `worktree:${LOGIN}` } },
      crossStoreLineage: { [LOGIN]: { comment: 'a' } },
      installationId: 'server'
    }
  ],
  ['reference.find', { query: 'x' }, { matches: [{ workspace: { id: LOGIN } }] }],
  [
    'workspacePorts.scan',
    {},
    { ports: [{ port: 3000, owner: { worktreeId: LOGIN } }, { port: 5432 }] }
  ],
  [
    'workspacePorts.scanHost',
    { worktree: `id:${LOGIN}` },
    { ports: [{ pid: 3, port: 3000, owner: { worktreeId: LOGIN } }] }
  ],
  [
    'updater.restartImpact',
    undefined,
    { chats: [{ title: 'Fix the login', worktreeId: LOGIN }], terminalPtyIds: [] }
  ],
  [
    'workspaceCleanup.report',
    undefined,
    { running: false, runs: [{ id: 'run-1', rows: [{ worktreeId: LOGIN }] }] }
  ],
  ['workspaceCleanup.oldOrcaChats', undefined, null],
  ['diagnostics.memory', {}, { worktrees: [{ worktreeId: LOGIN, repoId: 'login' }] }],
  ['emulator.list', {}, { sessions: [{ deviceUdid: 'phone-1', worktreeId: LOGIN }] }],
  ['emulator.listTabs', {}, { tabs: [{ tabId: 'her-phone', worktreeId: LOGIN, title: 'Pixel' }] }],
  ['layout.getRemoteSnapshots', undefined, { snapshots: {} }],
  ['mobileRelay.hosts.list', undefined, { hosts: [] }],
  ['mobileRelay.projectSections', undefined, { catalog: null }]
])("%s tells a member nothing about other people's projects", async (method, params, hers) => {
  expect(await mia(method, params)).toEqual(hers)
  // The same call shows an admin more, so it was the rule that shortened it.
  expect(await call('sam', method, params)).not.toEqual(hers)
})
