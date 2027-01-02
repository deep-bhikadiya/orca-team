import { beforeEach, describe, expect, it } from 'vitest'
import type { OrcaRuntimeService } from '../../runtime/orca-runtime'
import type { SessionReach } from './team-session-content'
import { layoutNarrower, narrowSessionStatus } from './team-session-status'

const HANDLES: Record<string, string> = { 'tab-m:l1': 'term-mine', 'tab-t:l2': 'term-theirs' }
// oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the reads the checks make.
const runtime = {
  parts: {
    records: { getTerminalHandleForPaneKey: (paneKey: string) => HANDLES[paneKey] ?? null },
    bots: {
      records: {
        list: () => [
          { id: 'nova', name: 'Nova', folderWorkspaceId: 'home-nova' },
          { id: 'scout', name: 'Scout', folderWorkspaceId: 'home-scout' }
        ]
      }
    }
  }
} as unknown as OrcaRuntimeService
let shared = false
const member: SessionReach = {
  has: (project) => project === 'repo-a' || project === 'folder:home-nova',
  terminal: (handle) =>
    handle === 'term-mine' ? 'owner' : handle === 'term-theirs' && shared ? 'view' : null
}
const narrow = (method: string, result: unknown) =>
  narrowSessionStatus(method, result, runtime, member)

const tab = (parentTabId: string, leafId: string, terminal: string | null) => ({
  type: 'terminal',
  id: `${parentTabId}-row`,
  parentTabId,
  leafId,
  terminal,
  title: '✳ Fix the invoice totals',
  generatedTitle: 'Fix the invoice totals',
  agentStatus: { state: 'waiting', prompt: 'Fix the invoice totals' },
  launchDraft: 'and then',
  parentLayout: {
    root: null,
    titlesByLeafId: { [leafId]: 'Fix' },
    buffersByLeafId: { [leafId]: 'x' }
  }
})
const agent = (paneKey: string, state: string) => ({ paneKey, state, prompt: 'p' })

describe('what a member sees of sessions', () => {
  beforeEach(() => (shared = false))

  it("lists someone else's tab without its state, prompt or live title, until it is shared", () => {
    const mine = tab('tab-m', 'l1', 'term-mine')
    const theirs = tab('tab-t', 'l2', 'term-theirs')
    const frame = { type: 'updated', worktree: 'w', tabsDelta: { tabs: [0, mine, theirs] } }
    expect(narrow('session.tabs.subscribe', frame)).toEqual({
      type: 'updated',
      worktree: 'w',
      tabsDelta: {
        tabs: [
          0,
          mine,
          {
            type: 'terminal',
            id: 'tab-t-row',
            parentTabId: 'tab-t',
            leafId: 'l2',
            terminal: 'term-theirs',
            title: 'Terminal',
            agentStatus: null,
            parentLayout: { root: null, titlesByLeafId: {}, buffersByLeafId: {} }
          }
        ]
      }
    })
    shared = true
    expect(narrow('session.tabs.subscribe', frame)).toEqual(frame)
  })

  it("does not say that someone else's bot works in a workspace of their project", () => {
    const row = (name: string, botId: string) => ({
      worktreeId: `repo-a::/${botId}`,
      bot: name,
      botOwner: { botId, botName: name }
    })
    const rows = [row('Nova', 'nova'), row('Scout', 'scout'), row('Gone', 'gone')]
    const shown = [
      row('Nova', 'nova'),
      { worktreeId: 'repo-a::/scout' },
      { worktreeId: 'repo-a::/gone' }
    ]
    for (const method of ['worktree.ps', 'worktree.list', 'worktree.detectedList']) {
      expect(narrow(method, { worktrees: rows }), method).toEqual({ worktrees: shown })
    }
  })

  it('says which work came from where only for sessions they see, also once it ended', () => {
    const contexts = (...panes: string[]) =>
      Object.fromEntries(panes.map((pane) => [pane, { taskId: 'task-1', dispatchId: 'work-1' }]))
    const answer = (...panes: string[]) => ({
      contexts: contexts(...panes),
      restoredContexts: contexts(...panes),
      revision: 3
    })
    const everyones = answer('tab-m:l1', 'tab-t:l2')
    expect(narrow('agentActivity.orchestration', everyones)).toEqual(answer('tab-m:l1'))
    const unchanged = { unchanged: true, revision: 3 }
    expect(narrow('agentActivity.orchestration', unchanged)).toEqual(unchanged)
  })

  it("draws someone else's tab without its title", () => {
    const pane = (handle: string) => ({ type: 'terminal', handle, title: 'Fix the invoice totals' })
    const drawn = (tabId: string, ...handles: [string, string]) => ({
      tabId,
      title: 'Fix the invoice totals',
      panes: { type: 'pane-split', first: pane(handles[0]), second: pane(handles[1]) }
    })
    const answer = (...tabs: unknown[]) => ({
      terminals: [],
      visualLayouts: [{ worktreeId: 'w', root: { type: 'group', tabs } }]
    })
    const mixed = drawn('tab-m', 'term-mine', 'term-theirs')
    const theirs = drawn('tab-t', 'term-theirs', 'term-theirs')
    const untitled = { ...pane('term-theirs'), title: null }
    expect(narrow('terminal.list', answer(mixed, theirs))).toEqual(
      answer(
        { ...mixed, panes: { ...mixed.panes, second: untitled } },
        { ...theirs, title: null, panes: { ...theirs.panes, first: untitled, second: untitled } }
      )
    )
    shared = true
    expect(narrow('terminal.list', answer(mixed, theirs))).toEqual(answer(mixed, theirs))
  })

  it('works out a workspace from the agents they may see', () => {
    const answer = {
      worktrees: [
        {
          worktreeId: 'repo-a::/w',
          status: 'permission',
          sidebarStatus: 'permission',
          preview: 'last line',
          agents: [agent('tab-m:l1', 'working'), agent('tab-t:l2', 'waiting')]
        }
      ]
    }
    expect(narrow('worktree.ps', answer)).toMatchObject({
      worktrees: [{ status: 'working', sidebarStatus: 'working', preview: '', agents: [{}] }]
    })
    shared = true
    expect(narrow('worktree.ps', answer)).toMatchObject({
      worktrees: [{ status: 'permission', sidebarStatus: 'permission', agents: [{}, {}] }]
    })
  })

  it("withholds events about someone else's terminal", () => {
    const event = (paneKey?: string) => ({ type: 'terminalSideEffects', batch: { paneKey } })
    const events = 'runtime.clientEvents.subscribe'
    expect(narrow(events, event('tab-m:l1'))).toEqual(event('tab-m:l1'))
    expect(narrow(events, event('tab-t:l2'))).toBeNull()
    expect(narrow(events, event())).toBeNull()
    expect(narrow(events, { type: 'reposChanged' })).toEqual({ type: 'reposChanged' })
  })

  it("keeps names made from someone else's session out of layout frames", () => {
    const read = layoutNarrower(runtime, member)
    const whole = (id: string, leafId: string) => ({
      id,
      generatedTitle: 'Fix',
      terminal: { root: null, panes: [{ leafId, liveTitle: 'Fix', ptyId: 'p' }] }
    })
    expect(
      read({
        type: 'snapshot',
        workspaces: [{ key: 'k', layout: { tabs: [whole('tab-m', 'l1'), whole('tab-t', 'l2')] } }]
      })
    ).toEqual({
      type: 'snapshot',
      workspaces: [
        {
          key: 'k',
          layout: {
            tabs: [
              whole('tab-m', 'l1'),
              { id: 'tab-t', terminal: { root: null, panes: [{ leafId: 'l2', ptyId: 'p' }] } }
            ]
          }
        }
      ]
    })
    const row = (id: string) => ({ id, generatedTitle: 'New', terminal: {} })
    const binding = (leafId: string) => ({ leafId, launchStatus: { prompt: 'New' } })
    const change = {
      key: 'k',
      change: 'records',
      tabs: { set: [row('tab-m'), row('tab-t')] },
      bindings: { set: [binding('l1'), binding('l2')] }
    }
    expect(read({ type: 'records', workspaces: [change] })).toEqual({
      type: 'records',
      workspaces: [
        {
          ...change,
          tabs: { set: [row('tab-m'), { id: 'tab-t', terminal: {} }] },
          bindings: { set: [binding('l1'), { leafId: 'l2' }] }
        }
      ]
    })
  })
})
