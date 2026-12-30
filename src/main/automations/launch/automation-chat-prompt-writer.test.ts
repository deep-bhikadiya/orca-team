import { expect, it, vi } from 'vitest'
import type { OrcaRuntimeService } from '../../runtime/orca-runtime'
import type { AutomationChatLaunchRequest } from './automation-chat-agent-launch'
import { reuseAutomationChat } from './automation-chat-session-reuse'

const send = vi.hoisted(() =>
  vi.fn(async (_caller: unknown, _message: { body: unknown }) => ({ ok: true as const }))
)
vi.mock('../../team/attribution/team-typist', () => ({
  withActingTypist: (body: object) => ({ ...body, typedBy: 'the acting person' })
}))
vi.mock('../../native-chat/agent-session-wire/host/structured-agent-session-registry', () => ({
  getStructuredAgentSessionHost: () => ({ send })
}))
vi.mock('../../runtime/session-tabs/chat/background-chat-tab-publication', () => ({
  publishChatTabInBackground: async () => undefined
}))

function reuse(savedWorkspaceId: string, automationWorkspaceId: string) {
  const store = {
    readOnly: false,
    selectWritableRecord: () => ({ kind: 'writable' }),
    isSessionUnreadable: () => false,
    getConversation: () => ({
      provider: 'claude',
      location: { workspaceId: savedWorkspaceId },
      currentFence: 'fence'
    })
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: reuse calls only these two.
  const runtime = {
    parts: {
      host: { openAgentSessionRecordStore: async () => store },
      chatHost: { ensureStructuredAgentSessionHost: async () => undefined }
    }
  } as unknown as OrcaRuntimeService
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: reuse reads only these fields.
  const request = {
    automation: {
      id: 'automation',
      agentId: 'claude',
      workspaceId: automationWorkspaceId,
      prompt: 'go'
    },
    run: { id: 'current', title: 't', scheduledFor: 1, createdAt: 2 },
    runs: [
      {
        id: 'previous',
        automationId: 'automation',
        sessionKind: 'chat',
        chatSessionId: 's1',
        createdAt: 1
      }
    ],
    gate: { check: () => {}, accept: () => {}, open: () => true }
  } as unknown as AutomationChatLaunchRequest
  return reuseAutomationChat(runtime, request)
}

it('signs the prompt as the person the automation runs as', async () => {
  await reuse('repo::/app', 'repo::/app')
  expect(send.mock.lastCall?.[1].body).toMatchObject({ typedBy: 'the acting person' })
})
