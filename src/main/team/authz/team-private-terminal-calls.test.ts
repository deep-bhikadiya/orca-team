// Ben runs an agent in a terminal nobody else was given. Mia works in the same project, so only the check of
// the terminal itself keeps her out.
import { afterEach, beforeEach, expect, it } from 'vitest'
import { LayoutApplyParams } from '../../../shared/rpc-contract/workspace-layout/workspace-layout-params'
import type { Person } from '../attribution/signed-in-team.test-support'
import { choicesOf } from './team-method-census.test-support'
import { terminalsEndedBy } from './team-ended-sessions'
import { panesPlacedBy } from './team-placed-panes'
import {
  LEAVES,
  OTHER_PROJECT,
  TABS,
  THEIRS,
  WORKSPACE,
  closeShop,
  launch,
  layout,
  openShop,
  paneOf,
  type Owner,
  type Shop
} from './team-shop.test-support'

const EMPTY_WORKSPACE = 'shop::/work/shop-fix'

let shop: Shop
beforeEach(() => {
  shop = openShop()
})
afterEach(closeShop)

const call = (person: Person, method: string, params: object): Promise<string> =>
  shop.call(person, method, params)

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
    (owner) => ({ pane: { worktreeId: WORKSPACE, tabId: TABS[owner], leafId: LEAVES[owner] } })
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
    'move its tab to another workspace',
    'layout.apply',
    (owner) =>
      layout({
        type: 'moveTabToWorkspace',
        toWorkspace: 'worktree:shop::/work/copy',
        tabs: [{ tabId: TABS[owner], newTabId: TABS[owner], newEntityId: TABS[owner] }]
      })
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
  ],
  [
    'make it forget what it goes on with',
    'layout.apply',
    (owner) =>
      layout({
        type: 'wake',
        tabId: TABS[owner],
        paneKeys: [paneOf(owner)],
        recordOnly: true
      })
  ]
])("a member can not %s when the terminal is a colleague's own (%s)", async (_what, method, on) => {
  expect(await call('mia', method, on('ben'))).toBe(THEIRS)
  expect(shop.done).toEqual([])
  expect(await call('mia', method, on('mia'))).toBe('done')
  expect(await call('sam', method, on('ben'))).toBe('done')
  expect(shop.done).toEqual([method, method])
})

it("a member can not split or resume a colleague's pane whose terminal ended with the server", async () => {
  shop.running = false
  const pane = (owner: Owner) => ({
    pane: { worktreeId: WORKSPACE, tabId: TABS[owner], leafId: LEAVES[owner] }
  })
  for (const [method, params] of [
    ['terminal.split', pane],
    ['terminal.recoverPane', (owner: Owner) => ({ paneKey: paneOf(owner), worktreeId: WORKSPACE })]
  ] as const) {
    expect(await call('mia', method, params('ben'))).toBe(THEIRS)
    expect(await call('mia', method, params('mia'))).toBe('done')
  }
})

it('a member can not delete a workspace or project that a colleague has a terminal in', async () => {
  const inside = [{ path: '/work/shop', head: 'a1', branch: 'main' }]
  const workspace = { worktree: `id:${WORKSPACE}`, force: true }
  expect(await call('mia', 'worktree.rm', workspace)).toBe(THEIRS)
  const ofThisStart = { selector: `id:${WORKSPACE}`, runtimeId: 'runtime-1' }
  expect(await call('mia', 'worktree.rm', { worktree: ofThisStart, hostId: 'local' })).toBe(THEIRS)
  expect(
    await call('mia', 'worktree.rm', {
      worktree: `id:${EMPTY_WORKSPACE}`,
      approvedNestedWorktrees: inside
    })
  ).toBe(THEIRS)
  expect(await call('mia', 'repo.rm', { repo: 'id:shop' })).toBe(THEIRS)
  expect(shop.done).toEqual([])
  expect(await call('mia', 'worktree.rm', { worktree: `id:${EMPTY_WORKSPACE}` })).toBe('done')
  expect(await call('sam', 'worktree.rm', workspace)).toBe('done')
  expect(await call('sam', 'repo.rm', { repo: 'id:shop' })).toBe('done')
})

it('a member can stop what is left of a workspace that is gone, but not name any folder as one', async () => {
  shop.herWorkspace = 'shop::/work/gone'
  // Anyone can save a tab under any id.
  shop.sharedPanes = [LEAVES.mia]
  shop.sharedWorkspace = 'shop::/'
  const stop = async (person: Person, ...worktreeIds: string[]) => {
    const params = { repo: 'shop', connectionId: null, worktreeIds }
    expect(await call(person, 'worktree.teardownMissingTerminals', params)).toBe('done')
    return Object(shop.params).worktreeIds
  }
  // Orca stops everything that was started below these folders, also outside of any project.
  const folders = ['shop::/', 'shop::/work', 'shop::/work/gone/']
  expect(await stop('mia', 'shop::/work/gone', ...folders)).toEqual(['shop::/work/gone'])
  expect(await stop('sam', ...folders)).toEqual(folders)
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
// can end or restart what runs in a pane, or make a pane. One that can belongs into ENDS_PANE in
// team-ended-sessions.ts or PLACES_PANE in team-placed-panes.ts.
const LEAVES_SESSIONS_ALONE = `
  clearEditorFileUntitled closeBrowserPage closeEmptyGroup createEmptyGroup equalizePanes movePane
  moveTab moveTabs openAgentSessionTab openBrowserPage openBrowserTab
  openEditorTab openRoomTab openSimulatorTab promotePreviewTab renameEditorFiles renamePane
  renameTab renameTabs replaceTabContent setBrowserTabProfile setChatPane setDefaultTabsApplied
  setDrawnGroupRatios setGroupRatios setPaneRatios setTabProps splitGroup startPane wake`

it("every way to change the shared layout is known to leave colleagues' sessions running, or is checked", () => {
  const unchecked = choicesOf(LayoutApplyParams, 'command.type').filter((type) => {
    const params = { command: { type, tabId: 'tab', leafId: LEAVES.mia } }
    return !terminalsEndedBy('layout.apply', params) && !panesPlacedBy('layout.apply', params)
  })
  expect(
    [...new Set(unchecked)].toSorted(),
    'Can the new command end what runs in a pane, or make one? Then add it to ENDS_PANE or PLACES_PANE, otherwise to the list here.'
  ).toEqual(LEAVES_SESSIONS_ALONE.trim().split(/\s+/).toSorted())
})
