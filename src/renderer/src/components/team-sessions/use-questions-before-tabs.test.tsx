// @vitest-environment happy-dom
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import type * as StatusFeed from '@/runtime/native-chat/status/structured-agent-session-status-feed'
import { useAppStore } from '@/store'
import { makeStructuredChatTab } from '@/store/slices/tabs/tab-group.test-fixture'
import type { AgentSessionTurnCompletionEvent } from '../../../../shared/agent-session/view/agent-session-turn-completion-wire'
import { structuredAgentSessionTabId } from '../../../../shared/agent-session/view/structured-agent-session-projection'
import { StructuredAgentSessionAttentionBridge } from '../native-chat/session/attention/StructuredAgentSessionAttentionBridge'

const CHAT = 'shared-chat'
const server = vi.hoisted((): { say: (event: AgentSessionTurnCompletionEvent) => void } => ({
  say: () => {}
}))
vi.mock('@/runtime/native-chat/requests/structured-agent-session-subscriptions', () => ({
  subscribeStructuredAgentSessionTurnCompletions: async (
    _target: unknown,
    say: (typeof server)['say']
  ) => {
    server.say = say
    return { unsubscribe: () => {} }
  }
}))
vi.mock('@/runtime/native-chat/status/structured-agent-session-status-feed', async (original) => ({
  ...(await original<typeof StatusFeed>()),
  getStructuredAgentSessionStatusFeed: () => ({
    getSnapshot: () => new Map(),
    getNamingSnapshot: () => new Map()
  })
}))
const hosts = vi.hoisted(() => [{ target: { kind: 'local' } }])
vi.mock('../settings/team/use-team-host', () => ({ useTeamHosts: () => hosts }))
const notified = vi.hoisted((): unknown[] => [])
vi.mock('@/attention/agent-attention-notification-delivery', () => ({
  deliverAgentAttentionNotification: ({ notificationId }: { notificationId: string }) =>
    notified.push(notificationId),
  readAgentAttentionNotificationSound: () => undefined
}))

const ask = (promptId: string): void =>
  server.say({
    type: 'prompt',
    prompt: {
      scope: {
        executionHostId: 'local',
        wslDistro: null,
        workspaceId: 'repo::/a',
        workspaceKind: 'git-worktree'
      },
      sessionId: CHAT,
      promptId,
      raisedAt: 1
    }
  })
const showTab = (isShown: boolean): void => {
  const tab = makeStructuredChatTab({
    id: structuredAgentSessionTabId(CHAT),
    entityId: CHAT,
    worktreeId: 'repo::/a',
    executionHostId: 'local'
  })
  useAppStore.setState({ unifiedTabsByWorktree: isShown ? { 'repo::/a': [tab] } : {} })
}

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  notified.length = 0
})

it('notifies once of the question that brings a closed chat back', async () => {
  showTab(false)
  render(<StructuredAgentSessionAttentionBridge />)
  await act(async () => {})
  act(() => ask('first'))
  expect(notified).toEqual([])
  act(() => showTab(true))
  expect(notified).toEqual([expect.stringContaining('first')])
  act(() => ask('second'))
  expect(notified).toEqual([expect.anything(), expect.stringContaining('second')])
})

it('stays quiet when someone opens the chat much later', async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: 0 })
  showTab(false)
  render(<StructuredAgentSessionAttentionBridge />)
  await act(async () => {})
  act(() => ask('first'))
  vi.setSystemTime(60_000)
  act(() => showTab(true))
  expect(notified).toEqual([])
})
