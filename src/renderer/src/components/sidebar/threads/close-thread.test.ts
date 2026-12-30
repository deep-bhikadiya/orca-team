import { beforeEach, expect, it, vi } from 'vitest'

const { rpc, state, findTeamChat } = vi.hoisted(() => {
  const layout: { unifiedTabsByWorktree: Record<string, unknown[]> } = { unifiedTabsByWorktree: {} }
  return { rpc: vi.fn(), state: layout, findTeamChat: vi.fn() }
})
vi.mock('@/store', () => ({ useAppStore: { getState: () => state } }))
vi.mock('@/runtime/rpc/calls/runtime-rpc-call', () => ({ callRuntimeRpc: rpc }))
vi.mock('@/runtime/rpc/compatibility/runtime-capability-proof', () => ({
  runtimeEnvironmentSupportsCapability: async () => true
}))
vi.mock('@/runtime/workspace-layout/server/server-layout-apply-routes', () => ({
  redrawServerLayoutWorkspace: () => true,
  serverLayoutApplyRoute: () => null
}))
vi.mock(
  '@/lib/agent-session/messaging/structured-delivery/structured-agent-session-message-sender',
  () => ({ stopStructuredAgentSessionSends: vi.fn() })
)
vi.mock('../../team-sessions/team-terminals', () => ({ findTeamChat }))

import { prepareThreadClose } from './close-thread'

const host = 'runtime:team-server'
const closed = { closed: true, retirementConfirmed: true }

beforeEach(() => {
  rpc.mockReset()
  state.unifiedTabsByWorktree = {
    'repo-a::/w/a': [
      {
        id: 'agent-session:chat',
        contentType: 'agent-session',
        entityId: 'chat',
        executionHostId: host
      }
    ]
  }
})

async function deleteThread(): Promise<boolean> {
  const where = [{}, { host, workspace: 'repo-a::/w/a', chat: 'chat' }]
  type Args = Parameters<typeof prepareThreadClose>
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: closing a chat reads only where it is.
  const args = where as unknown as Args
  const plan = await prepareThreadClose(...args)
  return plan.close(plan.check)
}

it('stops the agent of a deleted team chat, which its closed tab leaves running', async () => {
  rpc.mockImplementation(async (_target, _method, params, options) => {
    options.beforeSend?.()
    state.unifiedTabsByWorktree = {}
    return params.retiredChatSessionId ? { ...closed, agentStopped: true } : closed
  })
  findTeamChat.mockResolvedValue(true)
  expect(await deleteThread()).toBe(true)
  expect(rpc.mock.calls.map(([, method, params]) => [method, params.retiredChatSessionId])).toEqual(
    [
      ['session.tabs.close', undefined],
      ['session.tabs.close', 'chat']
    ]
  )
})

it('says so when that agent did not stop', async () => {
  rpc.mockResolvedValue(closed)
  findTeamChat.mockResolvedValue(true)
  expect(await deleteThread()).toBe(false)
})
