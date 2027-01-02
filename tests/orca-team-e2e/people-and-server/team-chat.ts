import { randomUUID } from 'node:crypto'
import { expect } from '@stablyai/playwright-test'
import {
  createStructuredAgentSessionOperationId,
  structuredAgentSessionCreateFingerprint
} from '../../../src/shared/agent-session/lifecycle/operations/structured-agent-session-mutation'
import { structuredAgentSessionMessageSendMutation } from '../../../src/shared/agent-session/requests/structured-agent-session-send-mutation'
import type { Person, Project } from './team-people'

type NewChat = { envelope: { sessionId: string }; worktree: string; agent: 'claude' }

/** What the app sends to start a chat with Claude in a project. */
export function newChat(project: Project): NewChat {
  const sessionId = randomUUID()
  const chat = { worktree: project.worktree, agent: 'claude' as const }
  const envelope = {
    sessionId,
    clientOperationId: createStructuredAgentSessionOperationId(randomUUID),
    expectedRuntimeFence: null,
    payloadFingerprint: structuredAgentSessionCreateFingerprint({ sessionId, ...chat })
  }
  return { envelope, ...chat }
}

export async function startChat(person: Person, project: Project): Promise<string> {
  const chat = newChat(project)
  const answer = await person.call<{ ok?: boolean }>('agentSession.create', chat)
  expect(answer.ok, JSON.stringify(answer)).not.toBe(false)
  return chat.envelope.sessionId
}

export const readChat = (person: Person, sessionId: string): Promise<{ page: { fence: number } }> =>
  person.call('agentSession.history', { sessionId, direction: 'before', limit: 50 })

/** What a person picked below the message box. */
type Picks = { model?: string; effort?: string }

const message = async (
  person: Person,
  sessionId: string,
  text: string,
  options?: Picks
): Promise<object> =>
  structuredAgentSessionMessageSendMutation({
    sessionId,
    clientOperationId: createStructuredAgentSessionOperationId(randomUUID),
    expectedRuntimeFence: (await readChat(person, sessionId)).page.fence,
    body: { kind: 'message', role: 'user', blocks: [{ type: 'text', text }] },
    ...(options && { options })
  })

/** Every text in a chat, as people see it: prompts, answers and notices. */
function textsIn(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.flatMap(textsIn)
  }
  if (typeof value !== 'object' || value === null) {
    return []
  }
  return Object.entries(value).flatMap(([key, held]) =>
    key === 'text' && typeof held === 'string' ? [held] : textsIn(held)
  )
}

/** Writes in the chat, waits until a text in it matches, and returns every text of the chat. */
export async function say(
  person: Person,
  sessionId: string,
  text: string,
  expected: RegExp,
  options?: Picks
): Promise<string[]> {
  await person.call('agentSession.send', await message(person, sessionId, text, options))
  let texts: string[] = []
  await expect
    .poll(
      async () => {
        texts = textsIn(await readChat(person, sessionId))
        return texts
      },
      { timeout: 90_000, message: `no answer to "${text}"` }
    )
    .toContainEqual(expect.stringMatching(expected))
  return texts
}
