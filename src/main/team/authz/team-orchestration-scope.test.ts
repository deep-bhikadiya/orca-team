import { describe, expect, it } from 'vitest'
import type { OrcaRuntimeService } from '../../runtime/orca-runtime'
import type { RpcContext, RpcMethod } from '../../runtime/rpc/core'
import { withTeamOrchestration, type workReach } from './team-orchestration-scope'

const THEIR_CHAT = '11111111-1111-4111-8111-111111111111'
const run = (id: string, handle: string | null, chat: string | null = null) => ({
  id,
  coordinator_handle: handle,
  coordinator_pane_key: null,
  coordinator_orca_session_id: chat
})
const RUNS = [run('run-mine', 'term_mine'), run('run-theirs', 'term_theirs')]
/** A colleague's chat in a project the member shares coordinates it. */
const CHAT_RUN = run('run-chat', null, THEIR_CHAT)
/** Work the member's own run handed out: to a colleague's terminal, their own, or a structured worker. */
const ASSIGNEES: Record<string, string> = {
  'to-theirs': 'term_theirs',
  'to-watched': 'term_watched',
  'to-mine': 'term_mine',
  'to-worker': 'structworker_1',
  'to-parent': 'structworker_2',
  'to-parent-of-finished': 'structworker_3',
  finished: 'term_theirs'
}
/** Workers that started a helper in a colleague's terminal: one still runs, one has ended. */
const HELPERS: Record<string, string[]> = {
  'to-parent': ['to-theirs'],
  'to-parent-of-finished': ['finished']
}
const dispatched = (id: string) =>
  ASSIGNEES[id] && {
    run_id: 'run-mine',
    assignee_handle: ASSIGNEES[id],
    assignee_pane_key: null,
    assignee_orca_session_id: null,
    creator_handle: 'term_mine',
    creator_pane_key: null,
    creator_orca_session_id: null
  }
// oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the reads the checks make.
const runtime = {
  parts: {
    records: { getTerminalHandleForPaneKey: () => null },
    bots: {
      records: {
        list: () => [
          { id: 'bot-1', name: 'Nova', folderWorkspaceId: 'home-nova' },
          { id: 'bot-2', name: 'Scout', folderWorkspaceId: 'home-scout' }
        ]
      }
    },
    host: {
      openAgentSessionRecordStore: async () => ({
        getConversation: (id: string) =>
          id === THEIR_CHAT
            ? { sessionId: id, location: { workspaceId: 'repo-a::/work/a' } }
            : null,
        latestClearedFrom: () => null
      })
    },
    orchestration: {
      getExistingOrchestrationDbForReceipts: () => null,
      getExistingOrchestrationDb: () => ({
        runs: { getRun: (id: string) => [...RUNS, CHAT_RUN].find((row) => row.id === id) },
        tasks: { getTask: (id: string) => ({ run_id: id.replace('task', 'run') }) },
        dispatches: { getDispatchContextById: dispatched },
        workerDispatches: {
          getWorkerDispatch: (id: string) =>
            id === 'finished' ? { state: 'succeeded' } : undefined
        },
        workerStops: { listHelperDispatchIds: (id: string) => HELPERS[id] ?? [] },
        remoteAttachments: { getRemoteDispatchAttachment: () => undefined }
      })
    }
  }
} as unknown as OrcaRuntimeService

const member: Parameters<typeof workReach>[1] = {
  has: (project) => project === 'repo-a' || project === 'folder:home-nova',
  terminal: (handle) =>
    handle === 'term_mine' ? 'owner' : handle === 'term_watched' ? 'view' : null
}

function call(name: string, access: object, params: unknown, answer: unknown = 'ran') {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: a minimal method for the wrapper under test.
  const method = { name, orchestrationAccess: access, handler: async () => answer } as never
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only the runtime is read.
  return withTeamOrchestration<RpcMethod>(method, member).handler(params, {
    runtime
  } as unknown as RpcContext)
}

describe("a member's reach into work agents hand to each other", () => {
  it('reaches runs and tasks through a session they may see', async () => {
    const reads = { kind: 'reads', targets: { run: 'run', task: 'task' } }
    expect(await call('orchestration.runShow', reads, { run: 'run-mine' })).toBe('ran')
    await expect(call('orchestration.runShow', reads, { run: 'run-theirs' })).rejects.toThrow()
    expect(await call('orchestration.taskShow', reads, { task: 'task-mine' })).toBe('ran')
    await expect(call('orchestration.taskShow', reads, { task: 'task-theirs' })).rejects.toThrow()
  })

  it("follows and changes a run that a colleague's chat in their project coordinates", async () => {
    const on = (kind: string) => ({ kind, targets: { id: 'run' } })
    expect(await call('orchestration.runShow', on('reads'), { id: 'run-chat' })).toBe('ran')
    expect(await call('orchestration.runUse', on('localOnly'), { id: 'run-chat' })).toBe('ran')
  })

  it('drives a session only with control of it, and never a group', async () => {
    const to = (kind: string) => ({ kind, targets: { to: 'party' } })
    expect(await call('orchestration.party', to('reads'), { to: 'term_watched' })).toBe('ran')
    await expect(call('orchestration.send', to('writes'), { to: 'term_watched' })).rejects.toThrow()
    await expect(call('orchestration.send', to('writes'), { to: '@all' })).rejects.toThrow()
    expect(await call('orchestration.send', to('writes'), { to: 'term_mine' })).toBe('ran')
  })

  it("writes to their own bots, and can't tell someone else's from one that isn't there", async () => {
    const send = (to: string) =>
      call('orchestration.send', { kind: 'writes', targets: { to: 'party' } }, { to })
    expect(await send('bot:nova')).toBe('ran')
    expect(await send('bot:bot-1')).toBe('ran')
    for (const to of ['bot:Scout', 'BOT:bot-2', 'bot:Nobody', 'bot-group-room:room-1']) {
      await expect(send(to), to).rejects.toThrow('You have no bot or group of bots with that name.')
    }
  })

  it('changes nothing through a session they only watch, also where Orca does not call it a change', async () => {
    const reach = (name: string, field: string, handle: string, caller?: string) =>
      call(
        `orchestration.${name}`,
        {
          kind: 'localOnly',
          ...(caller ? { caller, targets: {} } : { targets: { [field]: 'party' } })
        },
        { [field]: handle }
      )
    for (const [name, field, caller] of [
      ['gateCreate', 'from', 'from'],
      ['runCreate', 'from', 'from'],
      ['partyOpen', 'address'],
      ['peerMailDeliver', 'to'],
      ['workerDockAcknowledge', 'party']
    ] as const) {
      await expect(reach(name, field, 'term_watched', caller)).rejects.toThrow('another person')
      expect(await reach(name, field, 'term_mine', caller)).toBe('ran')
    }
    for (const name of ['partyLocation', 'workerDockSubscribe']) {
      expect(await reach(name, 'party', 'term_watched')).toBe('ran')
    }
  })

  it("follows work handed to a colleague's terminal, but never answers or stops it there", async () => {
    const on = (kind: string) => ({ kind, targets: { dispatch: 'dispatch' } })
    const reach = (name: string, kind: string, dispatch: string) =>
      call(`orchestration.${name}`, on(kind), { dispatch })
    expect(await reach('workerShow', 'reads', 'to-theirs')).toBe('ran')
    await expect(reach('approvalAnswer', 'writes', 'to-theirs')).rejects.toThrow()
    await expect(reach('approvalAnswer', 'writes', 'to-watched')).rejects.toThrow()
    await expect(reach('workerDockStop', 'localOnly', 'to-theirs')).rejects.toThrow()
    expect(await reach('approvalAnswer', 'writes', 'to-mine')).toBe('ran')
    expect(await reach('workerStop', 'writes', 'to-worker')).toBe('ran')
    // A stop reaches the helpers too, but not one that already ended.
    await expect(reach('workerStop', 'writes', 'to-parent')).rejects.toThrow()
    await expect(reach('workerDockStop', 'localOnly', 'to-parent')).rejects.toThrow()
    expect(await reach('workerStop', 'writes', 'to-parent-of-finished')).toBe('ran')
  })

  it('lists their own runs, and nothing that covers the whole server', async () => {
    const list = { kind: 'reads', collection: true, targets: { run: 'run' } }
    expect(await call('orchestration.runList', list, {}, { runs: RUNS })).toEqual({
      runs: [RUNS[0]]
    })
    await expect(call('orchestration.taskList', list, {})).rejects.toThrow()
    expect(await call('orchestration.taskList', list, { run: 'run-mine' })).toBe('ran')
    await expect(
      call('orchestration.reset', { kind: 'localOnly', targets: {} }, {})
    ).rejects.toThrow()
  })
})
