// Calls that end what runs in a pane without naming its terminal. Mia may not end Ben's session that way, and
// not lose the one that waits in his pane to start again since the server did.
import { afterEach, beforeEach, expect, it } from 'vitest'
import type { OrcaRuntimeService } from '../../runtime/orca-runtime'
import { signInTeam } from '../attribution/signed-in-team.test-support'
import { setActiveTeamDirectory, type TeamDirectory } from './team-directory'
import { endsAnothersSession, terminalsEndedBy } from './team-ended-sessions'

const LEAF = {
  mia: '11111111-1111-4111-8111-111111111111',
  ben: '22222222-2222-4222-8222-222222222222'
}
type Owner = keyof typeof LEAF
/** Mia split Ben's terminal and got a pane of her own in his tab. */
const HER_SPLIT = '33333333-3333-4333-8333-333333333333'

let workspaces: Record<Owner, string>
let directory: TeamDirectory
let running: boolean
let hasTabs: boolean
beforeEach(() => {
  workspaces = { mia: 'folder:her-notes', ben: 'shop::/work/shop' }
  directory = signInTeam({ projects: { mia: ['shop'], ben: ['shop'] } })
  directory.noteTerminalOwner('term_mia', 'mia', { leafId: LEAF.mia })
  directory.noteTerminalOwner('term_ben', 'ben', { leafId: LEAF.ben })
  directory.noteTerminalOwner('term_split', 'mia', { leafId: HER_SPLIT })
  hasTabs = true
})
afterEach(() => setActiveTeamDirectory(null))

const owners: Owner[] = ['mia', 'ben']
// oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only the tabs, the terminals and a named workspace are read.
const runtime = {
  parts: {
    layout: {
      subscribeWorkspaceLayouts: () => ({
        snapshot: (hasTabs ? owners : []).map((name) => ({
          layout: {
            worktreeId: workspaces[name],
            tabs: [
              // Moving a tab into another group gives it a new place in the bar and keeps its terminals' tab.
              {
                id: `bar-${name}`,
                entityId: `tab-${name}`,
                terminal: {
                  panes: [
                    { leafId: LEAF[name] },
                    ...(name === 'ben' ? [{ leafId: HER_SPLIT }] : [])
                  ]
                }
              },
              { id: 'file', entityId: 'file' }
            ]
          }
        })),
        unsubscribe: () => {}
      })
    },
    catalog: {
      showManagedWorktree: async (selector: string) => ({
        id: selector === 'branch:main' ? workspaces.ben : workspaces.mia
      })
    },
    queries: {
      listTerminals: async (worktree?: string) => ({
        terminals: [
          ...owners.map((name) => ({ name, handle: `term_${name}`, leafId: LEAF[name] })),
          { name: 'ben' as const, handle: 'term_split', leafId: HER_SPLIT }
        ]
          .filter(({ name }) => running && (!worktree || worktree === `id:${workspaces[name]}`))
          .map(({ name, handle, leafId }) => ({
            handle,
            tabId: `tab-${name}`,
            leafId,
            worktreeId: workspaces[name]
          }))
      })
    }
  }
} as unknown as OrcaRuntimeService

async function ends(method: string, params: object): Promise<boolean> {
  const named = terminalsEndedBy(method, params)
  return (
    named !== null &&
    endsAnothersSession(named, runtime, {
      isAnothers: (handle) => directory.terminalOwner(handle)?.id === 'ben'
    })
  )
}
const layout = (command: object) => ['layout.apply', { command }] as const

it.each<[string, (owner: Owner) => readonly [string, object]]>([
  ['closing its tab', (owner) => layout({ type: 'closeTabs', tabIds: [`tab-${owner}`] })],
  ['closing it by its place', (owner) => layout({ type: 'closeTabs', tabIds: [`bar-${owner}`] })],
  [
    'closing its pane',
    (owner) => layout({ type: 'closePane', tabId: `tab-${owner}`, leafId: LEAF[owner] })
  ],
  [
    'restarting its pane',
    (owner) =>
      layout({
        type: 'restartPane',
        tabId: `tab-${owner}`,
        paneKey: `tab-${owner}:${LEAF[owner]}`
      })
  ],
  [
    'saying what it goes on with',
    (owner) => layout({ type: 'sleep', paneKeys: [`tab-${owner}:${LEAF[owner]}`], records: [] })
  ],
  [
    'forgetting what it goes on with',
    (owner) => layout({ type: 'wake', paneKeys: [`tab-${owner}:${LEAF[owner]}`], recordOnly: true })
  ],
  [
    'closing its tab on the phone',
    (owner) => ['session.tabs.close', { worktree: 'w', tabId: `tab-${owner}` }]
  ],
  [
    'closing the row a phone shows for its pane',
    (owner) => ['session.tabs.close', { worktree: 'w', tabId: `tab-${owner}::${LEAF[owner]}` }]
  ],
  [
    'closing all terminals of the workspace',
    (owner) => ['terminal.closeAll', { worktree: `id:${workspaces[owner]}` }]
  ],
  [
    'archiving the workspace',
    (owner) => ['worktree.archive', { worktree: `id:${workspaces[owner]}` }]
  ],
  [
    'stopping what runs in it as if it were gone',
    (owner) => ['worktree.teardownMissingTerminals', { worktreeIds: [`${workspaces[owner]}/`] }]
  ],
  [
    'deleting the workspace, named by its branch',
    (owner) => ['worktree.rm', { worktree: owner === 'ben' ? 'branch:main' : 'branch:other' }]
  ]
])('%s ends a session, running or not', async (_what, call) => {
  for (running of [true, false]) {
    expect([await ends(...call('ben')), await ends(...call('mia'))]).toEqual([true, false])
  }
})

it("closing her own row on the phone leaves a colleague's pane in the same tab", async () => {
  const close = (tabId: string) => ends('session.tabs.close', { worktree: 'w', tabId })
  for (running of [true, false]) {
    expect(await close(`tab-ben::${HER_SPLIT}`)).toBe(false)
    expect(await close(`tab-ben::${LEAF.ben}`)).toBe(true)
  }
})

it('deleting a project or folder ends the sessions in it, running or not', async () => {
  const folder = (folderWorkspaceId: string) =>
    ends('folderWorkspace.delete', { folderWorkspaceId })
  for (running of [true, false]) {
    expect(await ends('repo.rm', { repo: 'id:shop' })).toBe(true)
    expect(await ends('repo.rm', { repo: 'id:garden' })).toBe(false)
    expect(await folder('her-notes')).toBe(false)
  }
  for (running of [true, false]) {
    workspaces.ben = 'folder:our-notes'
    expect(await folder('our-notes')).toBe(true)
    expect(await ends('repo.rm', { repo: 'id:shop' })).toBe(false)
  }
})

it("closing the whole tab from a terminal in it also ends a colleague's, running or not", async () => {
  const close = (terminal: string) => ends('terminal.closeTab', { terminal })
  for (running of [true, false]) {
    expect(await close('term_split')).toBe(true)
    expect(await close('term_mia')).toBe(false)
  }
})

it("a colleague's terminal from before the update is known only by itself and still counts", async () => {
  directory = signInTeam({ projects: { mia: ['shop'], ben: ['shop'] } })
  directory.noteTerminalOwner('term_ben', 'ben')
  running = true
  const paneKey = `tab-ben:${LEAF.ben}`
  const calls: (readonly [string, object])[] = [
    layout({ type: 'closeTabs', tabIds: ['bar-ben'] }),
    layout({ type: 'closePane', tabId: 'tab-ben', leafId: LEAF.ben }),
    layout({ type: 'restartPane', tabId: 'tab-ben', paneKey }),
    ['session.tabs.close', { worktree: 'w', tabId: 'tab-ben' }],
    ['terminal.closeTab', { terminal: 'term_split' }],
    ['terminal.stop', { worktree: 'id:shop::/work/shop' }],
    // The same folder, written in another way.
    ['terminal.stop', { worktree: 'id:shop::/work/shop/' }],
    ['worktree.teardownMissingTerminals', { worktreeIds: ['shop::/work/shop/'] }]
  ]
  for (const call of calls) {
    expect([call[0], await ends(...call)]).toEqual([call[0], true])
  }
})

it.each(['shop::/work/shop', 'shop::/work/shop/'])(
  "a colleague's terminal that no tab shows counts, with its workspace written as %s",
  async (workspace) => {
    running = true
    hasTabs = false
    expect(await ends('terminal.stop', { worktree: `id:${workspace}` })).toBe(true)
    expect(await ends('terminal.stop', { worktree: `id:${workspaces.mia}` })).toBe(false)
  }
)

it('renaming a tab, or opening one whose terminal has ended, ends nothing', () => {
  const [tabId, paneKey] = ['tab-ben', `tab-ben:${LEAF.ben}`]
  for (const command of [
    { type: 'renameTab', tabId },
    { type: 'startPane', tabId, paneKey },
    { type: 'wake', tabId, paneKeys: [paneKey] }
  ]) {
    expect(terminalsEndedBy(...layout(command))).toBeNull()
  }
})
