import { describe, expect, it } from 'vitest'
import type { OrcaRuntimeService } from '../../runtime/orca-runtime'
import type { RpcContext, RpcMethod } from '../../runtime/rpc/core'
import { withTeamOrchestration, type workReach } from './team-orchestration-scope'

const run = (id: string, handle: string) => ({
  id,
  coordinator_handle: handle,
  coordinator_pane_key: null,
  coordinator_orca_session_id: null
})
const RUNS = [run('run-mine', 'term_mine'), run('run-theirs', 'term_theirs')]
// oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the reads the checks make.
const runtime = {
  getTerminalHandleForPaneKey: () => null,
  getExistingOrchestrationDb: () => ({
    getRun: (id: string) => RUNS.find((row) => row.id === id),
    getTask: (id: string) => ({ run_id: id.replace('task', 'run') }),
    getDispatchContextById: () => undefined,
    getRemoteDispatchAttachment: () => undefined
  })
} as unknown as OrcaRuntimeService

const member: Parameters<typeof workReach>[1] = {
  isAnothers: () => false,
  has: (project) => project === 'repo-a',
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

  it('drives a session only with control of it, and never a group', async () => {
    const to = (kind: string) => ({ kind, targets: { to: 'party' } })
    expect(await call('orchestration.party', to('reads'), { to: 'term_watched' })).toBe('ran')
    await expect(call('orchestration.send', to('writes'), { to: 'term_watched' })).rejects.toThrow()
    await expect(call('orchestration.send', to('writes'), { to: '@all' })).rejects.toThrow()
    expect(await call('orchestration.send', to('writes'), { to: 'term_mine' })).toBe('ran')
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
