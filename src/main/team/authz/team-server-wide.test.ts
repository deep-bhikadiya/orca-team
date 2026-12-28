// Calls that Orca answers for the whole server, made by members through Orca's own dispatcher and handlers.
// Mia has the project `login`, Ben has `billing`.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { OrcaRuntimeService } from '../../runtime/orca-runtime'
import { eraseRpcMethods } from '../../runtime/rpc/core'
import { RpcDispatcher } from '../../runtime/rpc/dispatcher'
import { ALL_RPC_METHODS } from '../../runtime/rpc/methods/rpc-method-registry'
import { callFrom, signInTeam, type Person } from '../attribution/signed-in-team.test-support'
import { setActiveTeamDirectory } from './team-directory'

const LOGIN = 'login::/work/login'
const BILLING = 'billing::/work/billing'
const LOGIN_HOOK = 'wh_aaaaaaaaaaaaaaaa'
const BILLING_HOOK = 'wh_bbbbbbbbbbbbbbbb'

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
  return {
    getRuntimeId: () => 'server',
    getWebhooks: () => webhooks,
    listRepos: () => [
      { id: 'login', projectGroupId: 'web' },
      { id: 'billing', projectGroupId: 'finance' },
      { id: 'ideas', projectGroupId: 'both' }
    ],
    listFolderWorkspaces: () => [
      { id: 'notes', projectGroupId: 'both' },
      { id: 'taxes', projectGroupId: 'both' }
    ],
    subscribeWorkspaceLayouts: () => ({ snapshot: [], unsubscribe: () => {} }),
    listTerminals: async () => ({ terminals: running }),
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
    listWorktreeLineage: async () => ({
      'login::/work/fix': { parentWorktreeId: LOGIN },
      'login::/work/copy': { parentWorktreeId: BILLING },
      'billing::/work/fix': { parentWorktreeId: BILLING }
    }),
    listWorkspaceLineage: async () => ({
      'folder:notes': { parentWorkspaceKey: `worktree:${LOGIN}` },
      'folder:taxes': { parentWorkspaceKey: `worktree:${BILLING}` }
    }),
    listCrossStoreLineage: () => ({ [LOGIN]: { comment: 'a' }, [BILLING]: { comment: 'b' } }),
    readStoreInstallationId: async () => 'server',
    findWorkspaceReferences: async () => ({
      matches: [{ workspace: { id: LOGIN } }, { workspace: { id: BILLING } }]
    }),
    scanWorkspacePorts: async () => ({
      ports: [
        { port: 3000, owner: { worktreeId: LOGIN } },
        { port: 4000, owner: { worktreeId: BILLING } },
        { port: 5432 }
      ]
    }),
    scanWorkspacePortsOnHost: async () => ({
      ports: [
        { pid: 3, port: 3000, owner: { worktreeId: LOGIN } },
        { pid: 4, port: 4000, owner: { worktreeId: BILLING } }
      ]
    }),
    killWorkspacePort: doing('stop port'),
    killWorkspacePortOnHost: doing('stop port'),
    getUIState: () => ({}),
    updateUIState: doing('save'),
    updateUIStateWithHookTrust: doing('approve')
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
  ['layout.getRemoteSnapshots', undefined, { snapshots: {} }],
  ['mobileRelay.hosts.list', undefined, { hosts: [] }],
  ['mobileRelay.projectSections', undefined, { catalog: null }]
])("%s tells a member nothing about other people's projects", async (method, params, hers) => {
  expect(await mia(method, params)).toEqual(hers)
  // The same call shows an admin more, so it was the rule that shortened it.
  expect(await call('sam', method, params)).not.toEqual(hers)
})
