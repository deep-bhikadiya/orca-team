import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { setStructuredAgentSessionHost } from '../../native-chat/agent-session-wire/host/structured-agent-session-registry'
import {
  dispatcher,
  hostCalls,
  hostStub
} from '../../runtime/rpc/methods/structured-sessions/protocol/structured-agent-session-rpc.test-fixture'
import { request } from '../../runtime/rpc/methods/structured-sessions/protocol/structured-agent-session-rpc-client.test-fixture'
import { STRUCTURED_AGENT_SESSION_CLOSE_METHOD } from '../../runtime/rpc/methods/structured-sessions/conversation/structured-agent-session-close-method'
import { refusingStructuredAgentSessionCreatesClosedFirst } from '../../runtime/rpc/methods/structured-sessions/creation/structured-agent-session-close-before-create'
import { TeamDirectory, setActiveTeamDirectory } from './team-directory'
import { showTeamChatThatWaits } from './team-waiting-chat-tabs'

const CHAT = 'shared-chat'
const getSessionTabId = vi.fn<() => string | null>()
const setSessionTabVisibility = vi.fn(async () => {})

beforeEach(() => {
  const host = hostStub()
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: closing reads only where a chat is.
  host.deps.store.getConversation = ((id: string) =>
    id === CHAT
      ? { sessionId: CHAT, location: { workspaceId: 'repo-a::/w/a' } }
      : null) as unknown as typeof host.deps.store.getConversation
  getSessionTabId.mockReset().mockReturnValue('tab')
  setSessionTabVisibility.mockClear()
  Object.assign(host.tabs, { getSessionTabId, setSessionTabVisibility })
  Object.assign(host.reads, { agentStarting: () => false })
  hostCalls.readStatusSummary = vi.fn(() => ({ status: 'working' }))
  setStructuredAgentSessionHost(host)
})
afterEach(() => {
  setActiveTeamDirectory(null)
  setStructuredAgentSessionHost(null)
})

async function closeTab(): Promise<void> {
  const replies: string[] = []
  await dispatcher({}, [STRUCTURED_AGENT_SESSION_CLOSE_METHOD]).dispatchStreaming(
    request('agentSession.close', { sessionId: CHAT }),
    (raw) => replies.push(raw)
  )
  expect(JSON.parse(replies[0])).toMatchObject({ ok: true })
}

it("closes a chat's tab without stopping its agent, only on a team server", async () => {
  setActiveTeamDirectory(new TeamDirectory())
  await closeTab()
  expect(setSessionTabVisibility).toHaveBeenCalledWith(
    CHAT,
    false,
    undefined,
    expect.objectContaining({ background: true })
  )
  expect(hostCalls.close).not.toHaveBeenCalled()

  setActiveTeamDirectory(null)
  await closeTab()
  expect(hostCalls.close).toHaveBeenCalledWith(CHAT, 'user-close')
})

it('ends the agent of an idle chat when its tab is closed, also on a team server', async () => {
  setActiveTeamDirectory(new TeamDirectory())
  for (const summary of [
    { status: 'attention' },
    { status: 'idle', awaitsAnswer: true },
    { status: 'idle', backgroundTasks: [{ kind: 'agent', state: 'working' }] }
  ]) {
    hostCalls.readStatusSummary.mockReturnValueOnce(summary)
    await closeTab()
  }
  expect(hostCalls.close).not.toHaveBeenCalled()

  hostCalls.readStatusSummary.mockReturnValueOnce({ status: 'idle' })
  await closeTab()
  expect(hostCalls.close).toHaveBeenCalledWith(CHAT, 'user-close')
  // Not kept in the background, where it would still count as open after a usage limit.
  expect(setSessionTabVisibility).toHaveBeenLastCalledWith(
    CHAT,
    false,
    undefined,
    expect.not.objectContaining({ background: true })
  )
})

it('brings back the tab of a chat whose agent needs an answer, but not right after a close', async () => {
  const host = hostStub()
  let hidden = true
  host.deps.store.isSessionInBackground = () => hidden
  Object.assign(host.reads, {
    revealSession: async (sessionId: string) => ({
      sessionId,
      workspaceId: 'repo-a::/w/a',
      agent: 'claude',
      readable: true
    })
  })
  setStructuredAgentSessionHost(host)
  const publishStructuredAgentSessionTab = vi.fn(async () => {})
  const report = async (status: string) => {
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only what showing a tab reads.
    const args = [
      {
        parts: {
          bots: { records: { list: () => [] } },
          chats: { chatTabPersonOf: () => 'owner', publishStructuredAgentSessionTab }
        }
      },
      { sessionId: CHAT, status }
    ] as unknown as Parameters<typeof showTeamChatThatWaits>
    showTeamChatThatWaits(...args)
    await new Promise((resolve) => setImmediate(resolve))
  }
  await report('attention')
  setActiveTeamDirectory(new TeamDirectory())
  await report('working')
  expect(publishStructuredAgentSessionTab).not.toHaveBeenCalled()
  await report('attention')
  expect(publishStructuredAgentSessionTab).toHaveBeenCalledWith(
    expect.objectContaining({ sessionId: CHAT, activate: false })
  )
  // Closed again while the agent still waits: it stays closed until the next question.
  await report('attention')
  expect(publishStructuredAgentSessionTab).toHaveBeenCalledTimes(1)
  await report('working')
  hidden = false
  await report('attention')
  expect(publishStructuredAgentSessionTab).toHaveBeenCalledTimes(1)
})

it('still calls off a chat that is closed while it is being created', async () => {
  setActiveTeamDirectory(new TeamDirectory())
  const create = refusingStructuredAgentSessionCreatesClosedFirst(async () => {
    await closeTab()
    return { ok: true }
  })
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: a cancelled create reads only the bots.
  const context = {
    runtime: { parts: { bots: { records: { list: () => [] } } } }
  } as unknown as Parameters<typeof create>[1]
  getSessionTabId.mockReturnValue(null)
  expect(await create({ envelope: { sessionId: CHAT } }, context)).toMatchObject({ ok: false })
  // Once for the close itself, once for what the create still made.
  expect(hostCalls.close).toHaveBeenCalledTimes(2)
})
