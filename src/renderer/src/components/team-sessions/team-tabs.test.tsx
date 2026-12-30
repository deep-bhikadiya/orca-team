// @vitest-environment happy-dom
import { DndContext } from '@dnd-kit/core'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import type { DashboardAgentRow } from '@/lib/agent-status/presentation/dashboard-agent-row'
import { CompactAgentRow } from '@/components/sidebar/workspace-card/activity/worktree-card-compact-agent-row'
import type { TabBarItem } from '@/components/tab-bar/model/tab-bar-item-model'
import TabBarItemRow from '@/components/tab-bar/model/TabBarItemRow'
import type { TabBarItemActions } from '@/components/tab-bar/model/use-tab-bar-item-actions'
import { TabStripTooltipProvider } from '@/components/tab-bar/strip/TabStripTooltipProvider'
import { useAppStore } from '@/store'
import { chatPaneKey } from '#shared/agent-session/view/chat-pane-address'
import { toRemoteRuntimePtyId } from '../../../../shared/remote-runtime/remote-runtime-pty-id'
import type { TeamTerminal } from '../../../../shared/team/team-records'
import {
  closeWindow,
  mia,
  openWindowOnServer,
  SLOWLY,
  type ServerCall
} from './team-server-window.test-support'
import { TeamTerminalUsableOnly } from './TeamTabClosableOnly'

const WORKTREE = 'shop::/srv/projects/shop'
const SAM = { id: 'user-sam', displayName: 'Sam' }
const MIA = { id: 'user-mia', displayName: 'Mia' }
const noop = (): void => {}
// oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: these tests press nothing that acts on a tab.
const actions = new Proxy({}, { get: () => noop }) as TabBarItemActions

afterEach(() => {
  cleanup()
  closeWindow()
})

// Written by hand on purpose: a new kind of tab fails the type check until somebody has decided whether
// it shows a session. If it does, it must say who started that session, and SESSION_TABS must draw it.
const SHOWS_A_SESSION = {
  terminal: true,
  'agent-session': true,
  room: false,
  browser: false,
  editor: false,
  simulator: false
} as const satisfies Record<TabBarItem['type'], boolean>

type Kind = {
  [K in TabBarItem['type']]: (typeof SHOWS_A_SESSION)[K] extends true ? K : never
}[TabBarItem['type']]

/** Each kind of tab, for a session on the server, with what the window has to know about it. */
const SESSION_TABS: Record<Kind, (session: string) => { item: TabBarItem; prepare: () => void }> = {
  terminal: (session) => ({
    item: {
      ...identity(session),
      type: 'terminal',
      data: {
        id: `tab-${session}`,
        ptyId: null,
        worktreeId: WORKTREE,
        title: 'pnpm test',
        customTitle: null,
        color: null,
        sortOrder: 0,
        createdAt: 0
      }
    },
    prepare: () =>
      useAppStore.setState({
        ptyIdsByTabId: { [`tab-${session}`]: [toRemoteRuntimePtyId(session, 'team')] }
      })
  }),
  'agent-session': (session) => {
    const data = {
      id: `tab-${session}`,
      entityId: session,
      groupId: 'group',
      worktreeId: WORKTREE,
      executionHostId: 'runtime:team',
      contentType: 'agent-session',
      label: 'Claude Chat',
      customLabel: null,
      color: null,
      sortOrder: 0,
      createdAt: 0,
      agentSessionAgent: 'claude'
    } as const
    return {
      item: { ...identity(session), type: 'agent-session', data },
      prepare: () => useAppStore.setState({ unifiedTabsByWorktree: { [WORKTREE]: [data] } })
    }
  }
}
const identity = (session: string) => ({
  id: `tab-${session}`,
  unifiedTabId: `tab-${session}`,
  isPinned: false
})

type Answer = Pick<TeamTerminal, 'owner' | 'access'> & { canShare?: boolean }

/** A window on a server that says this about the session; on a server without a team, null. */
function openWindow(session: string, answer: Answer | null): ServerCall[] {
  return openWindowOnServer({
    'team.terminals.describe': answer
      ? {
          terminals: [{ terminal: session, owner: answer.owner, access: answer.access }],
          canShare: answer.canShare === true
        }
      : undefined,
    'team.members.list': { members: [{ ...mia('member').user, ...SAM }] },
    'team.projects.list': { grants: [] },
    'team.sessionAccess.list': { grants: [] }
  })
}

/** The session's tab, drawn by the tab bar, once the server has said whose it is. */
async function showTab(kind: Kind, session: string, answer: Answer | null): Promise<HTMLElement> {
  const calls = openWindow(session, answer)
  const { item, prepare } = SESSION_TABS[kind](session)
  prepare()
  render(
    <DndContext>
      <TabStripTooltipProvider>
        <TabBarItemRow
          item={item}
          bot={null}
          actions={actions}
          worktreeId={WORKTREE}
          groupId="group"
          generatedTabTitlesEnabled={false}
          tabCount={2}
          hasTabsToLeft={false}
          hasTabsToRight
          isActive
          isExpanded={false}
          dropIndicator={null}
          canToggleViewMode={false}
          isChatView={kind === 'agent-session'}
          viewModeTabId={undefined}
          canDuplicate={false}
          canCloseSplitPane={false}
          gitStatus={null}
        />
      </TabStripTooltipProvider>
    </DndContext>
  )
  await waitFor(() =>
    // The owner's picture is asked for as well.
    expect(calls.filter(({ method }) => method !== 'team.pictures.read')).toEqual([
      { method: 'team.terminals.describe', params: { terminals: [session] } }
    ])
  )
  // The answer reaches the tab after the call, whatever it says.
  await act(() => new Promise((resolve) => setTimeout(resolve, 0)))
  return screen.getByTestId('sortable-tab')
}

const owners = (element: HTMLElement): string[] =>
  within(element)
    .queryAllByText(/^Started by /)
    .map((label) => label.textContent ?? '')

/** What the tab offers: its × button, and in its menu Close and sharing. */
async function offers(tab: HTMLElement): Promise<Record<'button' | 'close' | 'share', boolean>> {
  const button = within(tab).queryByRole('button', { name: /^Close/ }) !== null
  fireEvent.contextMenu(tab)
  const menu = within(await screen.findByRole('menu', {}, SLOWLY))
  const close = menu.getByRole('menuitem', { name: /^Close(?! (Others|Tabs))/ })
  return {
    button,
    close: close.getAttribute('aria-disabled') !== 'true',
    share: menu.queryByRole('menuitem', { name: 'Share with a Teammate…' }) !== null
  }
}

// oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: these are its keys.
const KINDS = Object.keys(SESSION_TABS) as Kind[]
it.each(KINDS)('the tab of a session that a teammate started names them (%s)', async (kind) => {
  const tab = await showTab(kind, `sams-${kind}`, { owner: SAM, access: 'control' })
  expect(owners(tab)).toEqual(['Started by Sam'])
})

it.each<[string, Kind, Answer | null, Awaited<ReturnType<typeof offers>>]>([
  [
    "a teammate's terminal that they may only watch",
    'terminal',
    { owner: SAM, access: 'view' },
    { button: false, close: false, share: false }
  ],
  [
    "a teammate's chat, which is open to the whole project",
    'agent-session',
    { owner: SAM, access: 'view' },
    { button: true, close: true, share: false }
  ],
  [
    'their own terminal',
    'terminal',
    { owner: MIA, access: 'own', canShare: true },
    { button: true, close: true, share: true }
  ],
  [
    'a terminal on a server without a team',
    'terminal',
    null,
    { button: true, close: true, share: false }
  ]
])(
  'a member may close and share as their access allows: %s',
  async (name, kind, answer, offered) => {
    const tab = await showTab(kind, name, answer)
    expect(await offers(tab)).toEqual(offered)
  }
)

it.each<[TeamTerminal['access'], boolean]>([
  ['view', false],
  ['control', true]
])("a teammate's terminal can be fitted to one's own window: %s", async (access, offered) => {
  await showTab('terminal', `fit-${access}`, { owner: SAM, access })
  const ptyId = toRemoteRuntimePtyId(`fit-${access}`, 'team')
  render(<TeamTerminalUsableOnly ptyId={ptyId}>Fit here</TeamTerminalUsableOnly>)
  expect(screen.queryByText('Fit here') !== null).toBe(offered)
})

it('sharing a terminal from its tab opens the dialog with the teammates', async () => {
  const tab = await showTab('terminal', 'shared-terminal', {
    owner: MIA,
    access: 'own',
    canShare: true
  })
  fireEvent.contextMenu(tab)
  const share = { name: 'Share with a Teammate…' }
  fireEvent.click(await screen.findByRole('menuitem', share, SLOWLY))
  const dialog = await screen.findByRole('dialog', {}, SLOWLY)
  expect(await within(dialog).findByText('Sam')).toBeTruthy()
  expect(owners(tab)).toEqual([])
})

it.each([
  ['terminal', 'tab-sams-agent:pane'],
  ['chat', chatPaneKey('sams-agent')]
])("a teammate's agent in a %s is named in the sidebar too", async (kind, paneKey) => {
  openWindow('sams-agent', { owner: SAM, access: 'control' })
  if (kind === 'terminal') {
    SESSION_TABS.terminal('sams-agent').prepare()
  } else {
    useAppStore.setState({
      activeWorktreeId: WORKTREE,
      activeWorkspaceExecutionHostId: 'runtime:team'
    })
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the compact row reads only these fields.
  const agent = {
    paneKey,
    entry: {
      state: 'done',
      prompt: '',
      updatedAt: 0,
      stateStartedAt: 0,
      lastAssistantMessage: 'Done.',
      stateHistory: [],
      agentType: 'claude'
    },
    tab: { id: 'tab-sams-agent', worktreeId: WORKTREE, title: 'Claude', customTitle: null },
    agentType: 'claude',
    rowSource: 'live',
    state: 'done',
    startedAt: 0
  } as unknown as DashboardAgentRow
  render(
    <TabStripTooltipProvider>
      <CompactAgentRow agent={agent} now={0} onActivate={noop} showModel={false} />
    </TabStripTooltipProvider>
  )
  expect(await screen.findByText('Started by Sam')).toBeTruthy()
})
