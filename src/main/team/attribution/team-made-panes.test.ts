// A pane can wait in a tab with what somebody chose for it, until a colleague opens the tab. So the server has to know
// whose it is before anything runs in it. Calls go through Orca's own dispatcher.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { activeTeamDirectory } from '../authz/team-directory'
import {
  LEAVES,
  NEW_LEAF,
  SHARED_TAB,
  TABS,
  WORKSPACE,
  closeShop,
  layout,
  openShop,
  paneOf,
  type Shop
} from '../authz/team-shop.test-support'
import type { Person } from './signed-in-team.test-support'
import { setTeamStartRecorder } from './team-attribution'
import { recordTeamStarts } from './team-start-records'

const SECOND_LEAF = '99999999-9999-4999-8999-999999999999'
let shop: Shop
const audit = vi.fn(async () => 1)
beforeEach(() => {
  shop = openShop()
  recordTeamStarts(activeTeamDirectory()!, {
    recordTerminalOwner: async () => {},
    appendAudit: audit
  })
})
afterEach(() => {
  setTeamStartRecorder(null)
  closeShop()
  audit.mockClear()
})

const apply = (person: Person, command: object) =>
  shop.call(person, 'layout.apply', layout(command))
const personOf = (leafId: string): string | undefined => {
  const terminal = activeTeamDirectory()?.terminalInPane(leafId)
  return terminal && activeTeamDirectory()?.terminalOwner(terminal)?.id
}
const newTab = (leafId: string) => ({ type: 'createTerminalTab', tabId: SHARED_TAB, leafId })
const goesOnWith = (paneKey: string) => ({
  type: 'sleep',
  tabId: paneKey.split(':')[0],
  paneKeys: [paneKey],
  recordOnly: true,
  records: [
    {
      paneKey,
      worktreeId: `worktree:${WORKSPACE}`,
      agent: 'claude',
      providerSession: { key: 'session_id', id: 'conversation-1' },
      prompt: '',
      state: 'done',
      capturedAt: 1,
      updatedAt: 1
    }
  ]
})

it.each<[string, object, string[]]>([
  ['a new tab', newTab(NEW_LEAF), [NEW_LEAF]],
  [
    'the usual tabs of a workspace',
    {
      type: 'applyDefaultTabs',
      tabs: [
        { tabId: SHARED_TAB, leafId: NEW_LEAF },
        { tabId: TABS.mia, leafId: SECOND_LEAF }
      ]
    },
    [NEW_LEAF, SECOND_LEAF]
  ],
  [
    'a split',
    {
      type: 'splitPane',
      tabId: TABS.mia,
      leafId: LEAVES.mia,
      direction: 'vertical',
      newLeafId: NEW_LEAF
    },
    [NEW_LEAF]
  ]
])("%s is its maker's before anything runs in it", async (_what, command, panes) => {
  expect(await apply('mia', command)).toBe('done')
  expect(panes.map(personOf)).toEqual(panes.map(() => 'mia'))
  // Nothing was started yet, so the activity log has nothing to say.
  expect(audit).not.toHaveBeenCalled()
  // What it goes on with is then for her and the admins to say.
  const says = goesOnWith(`${SHARED_TAB}:${NEW_LEAF}`)
  expect(await apply('ben', says)).toContain("another person's session")
  expect(await apply('sam', says)).toBe('done')
  expect(personOf(NEW_LEAF)).toBe('mia')
})

it("an admin's tab is theirs too, and not for a member to fill", async () => {
  await apply('sam', newTab(NEW_LEAF))
  expect(personOf(NEW_LEAF)).toBe('sam')
  const says = goesOnWith(`${SHARED_TAB}:${NEW_LEAF}`)
  expect(await apply('mia', says)).toContain("another person's session")
})

it('a split gets its id before it is made, when the app leaves that to the server', async () => {
  const split = { tabId: TABS.mia, leafId: LEAVES.mia, direction: 'vertical' }
  await apply('mia', { type: 'splitPane', ...split })
  const { newLeafId } = Object(shop.params).command
  expect(newLeafId).toMatch(/^[0-9a-f-]{36}$/)
  expect(personOf(newLeafId)).toBe('mia')
})

it('a pane that nobody has goes to whoever says what it goes on with, not to who opens a tab', async () => {
  shop.sharedPanes = [NEW_LEAF]
  // A tab that is there already is not made again, so this says nothing about whose it is.
  await apply('ben', newTab(NEW_LEAF))
  expect(personOf(NEW_LEAF)).toBeUndefined()
  await apply('mia', goesOnWith(`${SHARED_TAB}:${NEW_LEAF}`))
  expect(personOf(NEW_LEAF)).toBe('mia')
})

it('an admin who saves how the panes of others go on leaves them theirs', async () => {
  for (shop.running of [true, false]) {
    expect(await apply('sam', goesOnWith(paneOf('ben')))).toBe('done')
    expect(personOf(LEAVES.ben)).toBe('ben')
  }
})

it('a tab says where it starts, but not which program is its shell', async () => {
  const creation = { startupCwd: '/work/shop/docs', shellOverride: '/work/shop/tool' }
  const kept = { startupCwd: '/work/shop/docs' }
  await apply('mia', { ...newTab(NEW_LEAF), creation })
  expect(shop.params).toMatchObject({ command: { creation: kept } })
  expect(Object(shop.params).command.creation).toEqual(kept)
  const tabs = [{ tabId: SHARED_TAB, leafId: SECOND_LEAF, creation }]
  await apply('mia', { type: 'applyDefaultTabs', tabs })
  expect(Object(shop.params).command.tabs).toEqual([{ ...tabs[0], creation: kept }])
})
