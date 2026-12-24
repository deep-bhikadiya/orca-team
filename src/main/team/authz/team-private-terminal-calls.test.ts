// Ben runs an agent in a terminal nobody else was given. Mia works in the same project, so only the check of
// the terminal itself keeps her out. The calls go through Orca's own dispatcher and their real params; what
// they would then do is only noted.
import { afterEach, beforeEach, expect, it } from 'vitest'
import { LayoutApplyParams } from '../../../shared/rpc-contract/workspace-layout/workspace-layout-params'
import type { OrcaRuntimeService } from '../../runtime/orca-runtime'
import { eraseRpcMethods } from '../../runtime/rpc/core'
import { RpcDispatcher } from '../../runtime/rpc/dispatcher'
import { ALL_RPC_METHODS } from '../../runtime/rpc/methods/rpc-method-registry'
import { setTeamRuntime, type TeamRuntime } from '../admin/team-runtime'
import { callFrom, signInTeam, type Person } from '../attribution/signed-in-team.test-support'
import { setActiveTeamDirectory } from './team-directory'
import { choicesOf } from './team-method-census.test-support'
import { terminalsEndedBy } from './team-terminal-scope'

const WORKSPACE = 'shop::/work/shop'
const EMPTY_WORKSPACE = 'shop::/work/shop-fix'
const OTHER_PROJECT = 'payroll::/work/payroll'
const TABS = {
  mia: '11111111-1111-4111-8111-111111111111',
  ben: '22222222-2222-4222-8222-222222222222'
}
const LEAF = '33333333-3333-4333-8333-333333333333'
type Owner = keyof typeof TABS
const paneOf = (owner: Owner) => `${TABS[owner]}:${LEAF}`

let done: string[]
let dispatcher: RpcDispatcher
beforeEach(() => {
  done = []
  const directory = signInTeam({
    projects: { mia: ['shop'], ben: ['shop'] },
    terminals: { term_mia: 'mia', term_ben: 'ben' }
  })
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: a launch into a workspace that is there reads nothing else.
  setTeamRuntime({ directory } as TeamRuntime)
  const owners: Owner[] = ['mia', 'ben']
  const runtime = {
    getRuntimeId: () => 'server',
    getDefaultCreateProjectParent: () => '/work',
    listRepos: () => [],
    listFolderWorkspaces: () => [],
    openAgentSessionRecordStore: async () => ({ getConversation: () => null }),
    getTerminalHandleForPaneKey: (pane: string) => {
      const owner = owners.find((name) => pane === paneOf(name))
      return owner ? `term_${owner}` : null
    },
    listTerminals: async (selector?: string) => ({
      terminals: owners
        .map((name) => ({
          handle: `term_${name}`,
          tabId: TABS[name],
          leafId: LEAF,
          worktreeId: WORKSPACE
        }))
        .filter(({ worktreeId }) => !selector || selector === `id:${worktreeId}`)
    }),
    resolveTerminalPane: (pane: string) => ({
      handle: 'term_1',
      worktreeId: pane === paneOf('mia') ? WORKSPACE : OTHER_PROJECT
    })
  }
  dispatcher = new RpcDispatcher({
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: what the checks look up, and what finding a pane answers.
    runtime: runtime as unknown as OrcaRuntimeService,
    methods: eraseRpcMethods(ALL_RPC_METHODS).flatMap((method) => {
      if (method.name.startsWith('orchestration.')) {
        return []
      }
      const handler = async () => {
        done.push(method.name)
      }
      return [method.name === 'terminal.resolvePane' ? method : { ...method, handler }]
    })
  })
})
afterEach(() => {
  setTeamRuntime(null)
  setActiveTeamDirectory(null)
})

/** 'done', or the words the person is refused with. */
async function call(person: Person, method: string, params: object): Promise<string> {
  const answer = await dispatcher.dispatch(
    { id: '1', authToken: '', method, params },
    callFrom(person)
  )
  return answer.ok ? 'done' : answer.error.message
}

const launch = (owner: Owner) => ({
  agent: 'claude',
  operationId: `1700000000000-${'a'.repeat(32)}`,
  target: { kind: 'existing', worktree: `id:${WORKSPACE}` },
  prompt: { text: 'Print the keys', delivery: 'submit' },
  reuseTerminal: { handle: `term_${owner}` }
})
const layout = (command: object) => ({
  command: { workspace: `worktree:${WORKSPACE}`, ...command }
})

it.each<[string, string, (owner: Owner) => object]>([
  ['start an agent in it', 'agent.launch', launch],
  ['start an agent in it again', 'agent.launchReplay', launch],
  [
    'make a chat of its conversation',
    'agentSession.create',
    (owner) => ({
      envelope: {
        sessionId: '44444444-4444-4444-8444-444444444444',
        clientOperationId: 'operation-1',
        expectedRuntimeFence: null,
        payloadFingerprint: 'a'.repeat(64)
      },
      worktree: `id:${WORKSPACE}`,
      agent: 'claude',
      resumeFrom: {
        providerSessionId: 'conversation-1',
        cliSource: { workspaceId: WORKSPACE, paneKey: paneOf(owner) }
      }
    })
  ],
  [
    'restart it after a crash',
    'terminal.recoverPane',
    (owner) => ({ paneKey: paneOf(owner), worktreeId: WORKSPACE })
  ],
  [
    'split it, which starts in its folder',
    'terminal.split',
    (owner) => ({ pane: { worktreeId: WORKSPACE, tabId: TABS[owner], leafId: LEAF } })
  ],
  [
    'ask which agent runs in it',
    'terminal.agentId',
    (owner) => ({ paneKey: paneOf(owner), worktreeId: WORKSPACE })
  ],
  [
    'restart its pane',
    'layout.apply',
    (owner) => layout({ type: 'restartPane', tabId: TABS[owner], paneKey: paneOf(owner) })
  ],
  [
    'say what it goes on with after a sleep',
    'layout.apply',
    (owner) =>
      layout({
        type: 'sleep',
        tabId: TABS[owner],
        paneKeys: [paneOf(owner)],
        records: [],
        recordOnly: true
      })
  ]
])("a member can not %s when the terminal is a colleague's own (%s)", async (_what, method, on) => {
  expect(await call('mia', method, on('ben'))).toBe(
    "This is another person's session. Ask a team admin for access."
  )
  expect(done).toEqual([])
  expect(await call('mia', method, on('mia'))).toBe('done')
  expect(await call('sam', method, on('ben'))).toBe('done')
  expect(done).toEqual([method, method])
})

it('a member can not delete a workspace or project that a colleague has a terminal in', async () => {
  const theirs = "This is another person's session. Ask a team admin for access."
  const inside = [{ path: '/work/shop', head: 'a1', branch: 'main' }]
  const workspace = { worktree: `id:${WORKSPACE}`, force: true }
  expect(await call('mia', 'worktree.rm', workspace)).toBe(theirs)
  expect(
    await call('mia', 'worktree.rm', {
      worktree: `id:${EMPTY_WORKSPACE}`,
      approvedNestedWorktrees: inside
    })
  ).toBe(theirs)
  expect(await call('mia', 'repo.rm', { repo: 'id:shop' })).toBe(theirs)
  expect(done).toEqual([])
  expect(await call('mia', 'worktree.rm', { worktree: `id:${EMPTY_WORKSPACE}` })).toBe('done')
  expect(await call('sam', 'worktree.rm', workspace)).toBe('done')
  expect(await call('sam', 'repo.rm', { repo: 'id:shop' })).toBe('done')
})

it('a member can not find a pane of a project they do not have, nor move a tab there', async () => {
  const find = (owner: Owner) => call('mia', 'terminal.resolvePane', { paneKey: paneOf(owner) })
  expect(await find('mia')).toBe('done')
  expect(await find('ben')).toBe('terminal_not_found')

  const move = (toWorkspace: string) =>
    call(
      'mia',
      'layout.apply',
      layout({
        type: 'moveTabToWorkspace',
        toWorkspace,
        groupId: 'group-1',
        tabs: [{ tabId: TABS.mia, newTabId: 'tab-2', newEntityId: 'file-2' }]
      })
    )
  expect(await move(`worktree:${OTHER_PROJECT}`)).toBe(
    'You do not have access to that project. Ask a team admin to add you.'
  )
  expect(await move('worktree:shop::/work/copy')).toBe('done')
})

// Written by hand on purpose: a command that Orca adds must fail here until somebody has looked whether it
// can end or restart what runs in a pane. One that can belongs into ENDS_PANE in team-terminal-scope.ts.
const ENDS_NO_SESSION = `
  applyDefaultTabs clearEditorFileUntitled closeBrowserPage closeEmptyGroup createEmptyGroup
  createTerminalTab equalizePanes movePane movePaneToNewTab moveTab moveTabToWorkspace moveTabs
  openAgentSessionTab openBrowserPage openBrowserTab openEditorTab openRoomTab openSimulatorTab
  promotePreviewTab renameEditorFiles renamePane renameTab renameTabs replaceTabContent
  setBrowserTabProfile setChatPane setDefaultTabsApplied setDrawnGroupRatios setGroupRatios
  setPaneRatios setTabProps splitGroup splitPane startPane wake`

it("every way to change the shared layout is known to leave colleagues' sessions running, or is checked", () => {
  const unchecked = choicesOf(LayoutApplyParams, 'command.type').filter(
    (type) => terminalsEndedBy('layout.apply', { command: { type, tabId: 'tab' } }) === null
  )
  expect(
    [...new Set(unchecked)].toSorted(),
    'Can the new command end what runs in a pane? Then add it to ENDS_PANE, otherwise to the list here.'
  ).toEqual(ENDS_NO_SESSION.trim().split(/\s+/).toSorted())
})
