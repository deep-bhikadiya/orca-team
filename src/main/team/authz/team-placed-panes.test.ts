// The app that makes a pane picks its id, and that id says whose the pane is. Mia must not get to make one that
// counts as Ben's: what she chose for it to run would start as him.
import { afterEach, beforeEach, expect, it } from 'vitest'
import type { Person } from '../attribution/signed-in-team.test-support'
import {
  LEAVES,
  NEW_LEAF,
  SHARED_TAB,
  TABS,
  THEIRS,
  WORKSPACE,
  closeShop,
  launch,
  layout,
  openShop,
  paneOf,
  type Shop
} from './team-shop.test-support'

let shop: Shop
beforeEach(() => {
  shop = openShop()
})
afterEach(closeShop)

const call = (person: Person, method: string, params: object): Promise<string> =>
  shop.call(person, method, params)

const inTab = (leafId: string) => ({
  worktree: `id:${WORKSPACE}`,
  tabId: '88888888-8888-4888-8888-888888888888',
  leafId
})
const agentIn = (leafId: string) => ({
  kind: 'explicit',
  worktree: `id:${WORKSPACE}`,
  agent: 'claude',
  providerSession: { key: 'session_id', id: 'conversation-1' },
  placement: { leafId }
})

it.each<[string, string, (leafId: string) => object]>([
  ['open a terminal', 'terminal.create', inTab],
  [
    'split a pane of her own',
    'terminal.split',
    (newLeafId) => ({
      pane: { worktreeId: WORKSPACE, tabId: TABS.mia, leafId: LEAVES.mia },
      newLeafId
    })
  ],
  [
    'start an agent',
    'agent.launch',
    (leafId) => {
      const { reuseTerminal: _none, ...params } = launch('mia')
      return { ...params, paneKey: `${SHARED_TAB}:${leafId}` }
    }
  ],
  ['go on with a saved agent', 'terminal.ensureAgentSession', agentIn],
  [
    'add a tab',
    'layout.apply',
    (leafId) => layout({ type: 'createTerminalTab', tabId: SHARED_TAB, leafId })
  ],
  [
    'add the usual tabs',
    'layout.apply',
    (leafId) => layout({ type: 'applyDefaultTabs', tabs: [{ tabId: SHARED_TAB, leafId }] })
  ],
  [
    'split a pane in the layout',
    'layout.apply',
    (newLeafId) =>
      layout({
        type: 'splitPane',
        tabId: TABS.mia,
        leafId: LEAVES.mia,
        direction: 'vertical',
        newLeafId
      })
  ],
  [
    'give a pane its own tab',
    'layout.apply',
    (leafId) =>
      layout({
        type: 'movePaneToNewTab',
        tabId: SHARED_TAB,
        leafId,
        groupId: 'group-1',
        windowDetach: { ptyId: null, startupCwd: '/work/shop' }
      })
  ]
])("a member can not %s under the id of a colleague's pane (%s)", async (_what, method, on) => {
  // His tab may be closed or wait for its terminal: the pane stays his.
  for (shop.running of [true, false]) {
    shop.done = []
    expect(await call('mia', method, on(LEAVES.ben))).toBe(THEIRS)
    expect(shop.done).toEqual([])
    expect(await call('mia', method, on(NEW_LEAF))).toBe('done')
    expect(await call('mia', method, on(LEAVES.mia))).toBe('done')
    expect(await call('sam', method, on(LEAVES.ben))).toBe('done')
  }
})

it("a member can arrange a tab that has a colleague's pane, but not add or drop such a pane", async () => {
  const arrange = (...leaves: string[]) => {
    const [first, second] = leaves.map((leafId) => ({ type: 'leaf', leafId }))
    const root = second ? { type: 'split', direction: 'vertical', first, second } : first
    return call('mia', 'session.tabs.updatePaneLayout', {
      worktree: `id:${WORKSPACE}`,
      tabId: SHARED_TAB,
      root
    })
  }
  shop.sharedPanes = [LEAVES.mia, LEAVES.ben]
  expect(await arrange(LEAVES.ben, LEAVES.mia)).toBe('done')
  expect(await arrange(LEAVES.mia)).toBe(THEIRS)
  shop.sharedPanes = [LEAVES.mia]
  expect(await arrange(LEAVES.mia, LEAVES.ben)).toBe(THEIRS)
  expect(await arrange(LEAVES.mia, NEW_LEAF)).toBe('done')
  expect(shop.done).toEqual(['session.tabs.updatePaneLayout', 'session.tabs.updatePaneLayout'])
})

it("a member can open a tab next to a colleague's", async () => {
  const params = { ...inTab(NEW_LEAF), callerPaneKey: paneOf('ben') }
  expect(await call('mia', 'terminal.create', params)).toBe('done')
})
