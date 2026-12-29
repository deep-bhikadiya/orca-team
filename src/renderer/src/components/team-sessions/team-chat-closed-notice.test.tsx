// @vitest-environment happy-dom
import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor
} from '@testing-library/react'
import { toast } from 'sonner'
import { afterEach, expect, it, vi } from 'vitest'
import { useTerminalBulkCloseActions } from '@/components/terminal/tab-lifecycle/use-terminal-bulk-close-actions'
import { prepareArchiveClose } from '@/components/sidebar/threads/unified/close-archived-pane'
import type { SavedThread, SidebarThread } from '@/components/sidebar/threads/thread-record'
import { ConfirmationDialogProvider } from '@/components/dismiss/confirmation/confirmation-dialog'
import { Toaster } from '@/components/ui/sonner'
import { createWorkspaceTabCloseCommands } from '@/lib/workspace/tabs/close/workspace-tab-close-commands'
import { useAppStore } from '@/store'
import {
  drawTabsFromMain,
  type TabsDrawnFromMain
} from '@/store/slices/tabs/tabs-drawn-from-main.test-fixture'
import type { Tab } from '../../../../shared/workspace-layout/tab-groups/tab-types'
import { closeWindow, openWindowOnServer, type ServerCall } from './team-server-window.test-support'
import { findTeamChat } from './team-terminals'

// Upstream's stand-in for the main process, which owns the tabs of this window.
vi.mock('@/runtime/rpc/calls/runtime-rpc-call', async (importOriginal) =>
  (
    await import('@/runtime/workspace-layout/testing/layout-apply-test-transport.test-fixture')
  ).runtimeRpcClientWithLayoutApply(await importOriginal())
)
vi.mock('@/runtime/workspace-layout/frames/runtime-layout-client', async (importOriginal) =>
  (
    await import('@/runtime/workspace-layout/testing/layout-apply-test-transport.test-fixture')
  ).runtimeLayoutClientWithTestFrames(await importOriginal())
)

const WORKTREE = 'shop::/srv/projects/shop'
let main: TabsDrawnFromMain | undefined

afterEach(() => {
  main?.close()
  toast.dismiss()
  cleanup()
  closeWindow()
})

function chatTab(sessionId: string): Tab {
  return {
    id: `tab-${sessionId}`,
    entityId: sessionId,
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
  }
}

const useBulkClose = () =>
  useTerminalBulkCloseActions({
    activeWorktreeId: WORKTREE,
    closeFile: vi.fn(),
    closeTab: vi.fn(),
    queueEditorCloseRequests: vi.fn()
  })

/** Every way a person closes tabs that hold chats: the chat `tab`, while `other` stays. */
const WAYS = {
  'its own tab': async (tab: Tab) =>
    createWorkspaceTabCloseCommands({ worktreeId: WORKTREE, groupTabs: [tab] }).closeItem(tab.id, {
      skipRunningProcessConfirm: true
    }),
  'Close Others': async (_tab: Tab, other: Tab) => {
    const { result } = renderHook(useBulkClose, { wrapper: ConfirmationDialogProvider })
    act(() => result.current.handleCloseOthers(other.id))
    fireEvent.click(await screen.findByRole('button', { name: 'Close tabs' }))
  },
  'Mark as done': async (tab: Tab) => {
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: what closing a chat reads of its thread.
    const thread = { paneKey: tab.id, tab: { id: tab.id } } as unknown as SidebarThread
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the saved fields that name the chat.
    const saved = {
      workspace: WORKTREE,
      host: 'runtime:team',
      chat: tab.entityId,
      agent: 'claude'
    } as SavedThread
    await prepareArchiveClose(thread, saved).run(
      () => true,
      () => {}
    )
  }
}

/** Two open chats on the server; the first one is closed this way. */
async function closeChat(
  way: keyof typeof WAYS,
  sessionId: string,
  isTeamServer: boolean
): Promise<ServerCall[]> {
  const calls = openWindowOnServer({
    'team.terminals.describe': isTeamServer
      ? { terminals: [{ terminal: sessionId, owner: null, access: 'control' }], canShare: false }
      : undefined,
    'session.tabs.close': () => {
      if (way === 'Mark as done') {
        // The server's new list of tabs, which this window is not subscribed to here.
        useAppStore.setState({ unifiedTabsByWorktree: { [WORKTREE]: [chatTab('other')] } })
      }
      return { closed: true, retirementConfirmed: true, agentStopped: true }
    }
  })
  const tabs = [chatTab(sessionId), chatTab('other')]
  useAppStore.setState({
    unifiedTabsByWorktree: { [WORKTREE]: tabs },
    groupsByWorktree: {
      [WORKTREE]: [
        {
          id: 'group',
          worktreeId: WORKTREE,
          activeTabId: tabs[0].id,
          tabOrder: tabs.map(({ id }) => id)
        }
      ]
    }
  })
  useAppStore.setState({ tabBarOrderByWorktree: { [WORKTREE]: tabs.map(({ id }) => id) } })
  main = await drawTabsFromMain(useAppStore)
  // The stand-in draws every tab as one of this computer's; these are the server's.
  useAppStore.setState({ unifiedTabsByWorktree: { [WORKTREE]: tabs } })
  render(<Toaster />)
  await findTeamChat({ kind: 'environment', environmentId: 'team' }, sessionId)
  await WAYS[way](tabs[0], tabs[1])
  await waitFor(() =>
    expect(useAppStore.getState().unifiedTabsByWorktree[WORKTREE].map(({ id }) => id)).toEqual([
      'tab-other'
    ])
  )
  return calls
}

const NOTICE = 'Chat closed for everyone in this project'

it.each(['its own tab', 'Close Others', 'Mark as done'] as const)(
  'whoever closes a chat on a team server is told that it closed for everyone, and can open it again (%s)',
  async (way) => {
    const calls = await closeChat(way, `chat-${way}`, true)
    await screen.findByText(NOTICE)
    expect(screen.queryByText(/^Its agent stopped too/) !== null).toBe(way === 'Mark as done')
    fireEvent.click(screen.getByRole('button', { name: 'Open Again' }))
    await waitFor(() =>
      expect(calls).toContainEqual({
        method: 'agentSession.reveal',
        params: expect.objectContaining({ sessionId: `chat-${way}` })
      })
    )
  }
)

it.each(['its own tab', 'Close Others', 'Mark as done'] as const)(
  'closing a chat on any other Orca server says nothing (%s)',
  async (way) => {
    await closeChat(way, `plain-${way}`, false)
    // ast-grep-ignore: test-no-real-time-wait-tsx -- nothing may appear, so there is nothing to wait for
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)))
    expect(screen.queryByText(NOTICE)).toBeNull()
  }
)
