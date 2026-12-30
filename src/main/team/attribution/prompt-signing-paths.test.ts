// A message typed in the chat box, sent or edited, shows who was signed in on that computer. The server
// decides that itself: what the app says about its own account can be made up.
import { afterEach, beforeEach, expect, it } from 'vitest'
import { z } from 'zod'
import { agentSessionSendBodyFingerprint } from '../../../shared/agent-session/requests/structured-agent-session-send-mutation'
import { EVERY_AGENT_CHAT } from '../../../shared/native-chat/every-agent-chat.test-fixture'
import { setStructuredAgentSessionHost } from '../../native-chat/agent-session-wire/host/structured-agent-session-registry'
import {
  HOST_TEST_LOCATION,
  HOST_TEST_SESSION as CHAT,
  hostTestMessage,
  hostTestOperationId
} from '../../native-chat/agent-session-wire/host/testing/structured-agent-session-host-test-data.test-fixture'
import { openBatchTurn } from '../../native-chat/agent-session-wire/host/testing/structured-agent-session-queue-batch.test-fixture'
import {
  createQueuedMessageTestRig,
  type QueuedMessageTestRig
} from '../../native-chat/agent-session-wire/host/testing/structured-agent-session-queued-message-rig.test-fixture'
import { request } from '../../runtime/rpc/methods/structured-sessions/protocol/structured-agent-session-rpc-client.test-fixture'
import { dispatcher } from '../../runtime/rpc/methods/structured-sessions/protocol/structured-agent-session-rpc.test-fixture'
import { STRUCTURED_AGENT_SESSION_METHODS } from '../../runtime/rpc/methods/structured-sessions/structured-agent-session'
import type { RpcDispatcher } from '../../runtime/rpc/dispatcher'
import { setActiveTeamDirectory } from '../authz/team-directory'
import { callFrom, signInTeam } from './signed-in-team.test-support'

let rig: QueuedMessageTestRig
let server: RpcDispatcher

beforeEach(async () => {
  signInTeam({ projects: { mia: ['repo-a'], ben: ['repo-a'] } })
  rig = await createQueuedMessageTestRig({
    location: { ...HOST_TEST_LOCATION, workspaceId: 'repo-a::/work/tree' }
  })
  setStructuredAgentSessionHost(rig.host)
  const settings = { nativeChatProviders: EVERY_AGENT_CHAT }
  server = dispatcher({
    parts: {
      host: {
        openAgentSessionRecordStore: async () => rig.store,
        getRuntimeId: () => 'server',
        pairedDeviceName: () => null,
        pairedDeviceAccount: () => ({ id: 'team:olivia', name: 'Olivia', computer: 'Desk' }),
        getClientSettings: () => settings,
        requireStore: () => ({ getSettings: () => settings })
      }
    }
  })
})
afterEach(async () => {
  setStructuredAgentSessionHost(null)
  setActiveTeamDirectory(null)
  await rig.dispose()
})

async function call(person: string, method: string, fields: Record<string, unknown>) {
  const envelope = rig.envelope(fields, method, hostTestOperationId())
  const answer = await server.dispatch(request(method, { envelope, ...fields }), callFrom(person))
  expect(answer).toMatchObject({ ok: true, result: { ok: true } })
}

const signature = (id: string, name: string) => ({
  by: 'device',
  deviceId: `${id}-laptop`,
  account: name,
  accountId: `team:${id}`
})

/** Each message as the chat shows it, and the ones that wait: its words and who wrote it. */
async function shown() {
  const history = await rig.host.history({ sessionId: CHAT, direction: 'tail' })
  if (!history.ok) {
    throw new Error('history refused')
  }
  const { items, queuedMessages } = history.page
  return {
    sent: items.flatMap(({ body }) => (body.kind === 'message' ? [body] : [])),
    waiting: queuedMessages ?? []
  }
}

it('signs a sent message with the person signed in, not with the account the app names', async () => {
  await call('mia', 'agentSession.send', { body: hostTestMessage('Fix the login') })
  expect((await shown()).sent).toMatchObject([
    { blocks: [{ type: 'text', text: 'Fix the login' }], typedBy: signature('mia', 'Mia') }
  ])
})

it('signs a waiting message with whoever changed it last', async () => {
  await openBatchTurn(rig)
  await call('mia', 'agentSession.send', {
    body: hostTestMessage('Fix the login'),
    delivery: 'queue-if-active'
  })
  const [card] = (await shown()).waiting
  expect(card?.body.typedBy).toEqual(signature('mia', 'Mia'))
  await call('ben', 'agentSession.queuedMessageUpdate', {
    messageId: card?.messageId,
    expectedBodyFingerprint: card && agentSessionSendBodyFingerprint(CHAT, card.body),
    text: 'Fix the login and the logout'
  })
  expect((await shown()).waiting).toMatchObject([
    {
      messageId: card?.messageId,
      body: {
        blocks: [{ type: 'text', text: 'Fix the login and the logout' }],
        typedBy: signature('ben', 'Ben')
      }
    }
  ])
})

// Written by hand so that a new way to change a chat fails here until somebody decides whether it brings
// a person's words, and whose.
const WHOSE_WORDS = {
  // Signed, as tested above.
  send: 'the caller',
  queuedMessageUpdate: 'the caller',
  // Reach the agent without being a message: tested in chat-writer.test.ts.
  respondToApproval: 'the caller',
  respondToQuestion: 'the caller',
  threadGoal: 'the caller',
  // Already signed when they were written.
  queuedMessageSend: 'the writer of the message',
  queuedMessagesSendAll: 'the writer of the message',
  queuedMessagesResume: 'the writer of the message',
  cancel: 'nobody',
  conversationCommand: 'nobody',
  create: 'nobody',
  ensure: 'nobody',
  queuedMessageDelete: 'nobody',
  queuedMessageMove: 'nobody',
  rewind: 'nobody',
  setOption: 'nobody',
  setTargetSelection: 'nobody'
}

it('every way to change a chat has a decision about whose words it brings', () => {
  const changes = STRUCTURED_AGENT_SESSION_METHODS.flatMap(({ name, params }) => {
    const accepts = params && z.toJSONSchema(params, { io: 'input', unrepresentable: 'any' })
    // Each change carries an id, so that sending it twice changes the chat once.
    return JSON.stringify(accepts).includes('"clientOperationId"') ? [name] : []
  })
  expect(changes.toSorted()).toEqual(
    Object.keys(WHOSE_WORDS)
      .map((name) => `agentSession.${name}`)
      .toSorted()
  )
})
