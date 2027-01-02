import { afterEach, expect, it } from 'vitest'
import type { Worktree } from '#shared/worktree/types'
import { setActiveTeamDirectory } from '../authz/team-directory'
import { signInTeam } from './signed-in-team.test-support'
import { describeTeamWorkspaces } from './team-workspaces'

const PRICES = 'shop::/srv/shop-prices'
const INVOICES = 'billing::/srv/billing-invoices'
const INSTANCES: Record<string, string> = { [PRICES]: 'prices-1', [INVOICES]: 'invoices-1' }

afterEach(() => setActiveTeamDirectory(null))

/** What the server says about both workspaces to someone, after `madeOn` made the first one. */
function describe(
  actor: { id: string; role: 'owner' | 'member' },
  {
    madeOn,
    noted = {},
    tabs = {}
  }: { madeOn?: string; noted?: Record<string, 'mia' | 'ben'>; tabs?: Record<string, object[]> }
) {
  const directory = signInTeam({
    projects: { mia: ['shop'], ben: ['shop', 'billing'] },
    terminals: noted
  })
  const creatorProvenance: Worktree['creatorProvenance'] = madeOn
    ? { kind: 'paired-device', deviceId: madeOn }
    : undefined
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: it reads nothing else of the runtime.
  const runtime = {
    listFolderWorkspaces: () => [],
    parts: {
      host: {
        requireStore: () => ({
          getWorktreeMeta: (id: string) => ({ creatorProvenance, instanceId: INSTANCES[id] })
        })
      },
      tabs: {
        mobileSessionTabsByWorktree: new Map(
          Object.entries(tabs).map(([id, open]) => [id, { tabs: open }])
        )
      },
      records: { getTerminalHandleForPaneKey: (pane: string) => `terminal-in-${pane}` }
    }
  } as unknown as Parameters<typeof describeTeamWorkspaces>[1]
  return describeTeamWorkspaces(directory, runtime, actor, [PRICES, INVOICES])
}

type Person = { isYou: boolean; displayName: string }
const nameOf = ({ isYou, displayName }: Person) => (isYou ? 'you' : displayName)
const makers = (...asked: Parameters<typeof describe>) =>
  describe(...asked).map(({ madeBy }) => madeBy && nameOf(madeBy))

it('tells a member who made a workspace only in their own projects', () => {
  const noted = { 'workspace:prices-1': 'ben', 'workspace:invoices-1': 'ben' } as const
  expect(makers({ id: 'mia', role: 'member' }, { noted })).toEqual(['Ben', null])
  expect(makers({ id: 'ben', role: 'member' }, { noted })).toEqual(['you', 'you'])
  expect(makers({ id: 'olivia', role: 'owner' }, { noted })).toEqual(['Ben', 'Ben'])
})

it('names nobody for a new workspace at the path of an old one', () => {
  const noted = { 'workspace:prices-0': 'ben', [`workspace:${PRICES}`]: 'ben' } as const
  expect(makers({ id: 'olivia', role: 'owner' }, { noted })).toEqual([null, null])
})

it('goes by the device for a workspace from before makers were noted', () => {
  const olivia = { id: 'olivia', role: 'owner' } as const
  expect(makers(olivia, { madeOn: 'mia-laptop' })).toEqual(['Mia', 'Mia'])
  // Elsewhere an unknown device counts as the owner's; here that would name the wrong person.
  expect(makers(olivia, { madeOn: 'a-forgotten-browser' })).toEqual([null, null])
  expect(makers(olivia, {})).toEqual([null, null])
})

it('tells who has a terminal or chat open in a workspace, once each', () => {
  const noted = { 'terminal-in-tab-1:leaf-1': 'ben', 'chat-1': 'mia', 'chat-2': 'ben' } as const
  const open = [
    { type: 'terminal', parentTabId: 'tab-1', leafId: 'leaf-1' },
    { type: 'agent-session', sessionId: 'chat-1' },
    { type: 'agent-session', sessionId: 'chat-2' },
    { type: 'agent-session', sessionId: 'a-chat-of-nobody' },
    { type: 'browser' }
  ]
  const tabs = { [PRICES]: open, [INVOICES]: open }
  const inThem = (actor: Parameters<typeof describe>[0]) =>
    describe(actor, { noted, tabs }).map(({ sessionsOf }) => sessionsOf?.map(nameOf))
  expect(inThem({ id: 'ben', role: 'member' })).toEqual([
    ['you', 'Mia'],
    ['you', 'Mia']
  ])
  // Mia doesn't have the second project.
  expect(inThem({ id: 'mia', role: 'member' })).toEqual([['Ben', 'you'], []])
})
