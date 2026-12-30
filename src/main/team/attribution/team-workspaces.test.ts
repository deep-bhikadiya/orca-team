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
  { madeOn, noted = {} }: { madeOn?: string; noted?: Record<string, 'mia' | 'ben'> }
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
      }
    }
  } as unknown as Parameters<typeof describeTeamWorkspaces>[1]
  return describeTeamWorkspaces(directory, runtime, actor, [PRICES, INVOICES]).map(
    ({ madeBy }) => madeBy && (madeBy.isYou ? 'you' : madeBy.displayName)
  )
}

it('tells a member who made a workspace only in their own projects', () => {
  const noted = { 'workspace:prices-1': 'ben', 'workspace:invoices-1': 'ben' } as const
  expect(describe({ id: 'mia', role: 'member' }, { noted })).toEqual(['Ben', null])
  expect(describe({ id: 'ben', role: 'member' }, { noted })).toEqual(['you', 'you'])
  expect(describe({ id: 'olivia', role: 'owner' }, { noted })).toEqual(['Ben', 'Ben'])
})

it('names nobody for a new workspace at the path of an old one', () => {
  const noted = { 'workspace:prices-0': 'ben', [`workspace:${PRICES}`]: 'ben' } as const
  expect(describe({ id: 'olivia', role: 'owner' }, { noted })).toEqual([null, null])
})

it('goes by the device for a workspace from before makers were noted', () => {
  const olivia = { id: 'olivia', role: 'owner' } as const
  expect(describe(olivia, { madeOn: 'mia-laptop' })).toEqual(['Mia', 'Mia'])
  // Elsewhere an unknown device counts as the owner's; here that would name the wrong person.
  expect(describe(olivia, { madeOn: 'a-forgotten-browser' })).toEqual([null, null])
  expect(describe(olivia, {})).toEqual([null, null])
})
