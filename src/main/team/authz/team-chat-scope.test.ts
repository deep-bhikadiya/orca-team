import { expect, it } from 'vitest'
import { actsInAnothersChat } from './team-chat-scope'

it("lets a member read a colleague's chat but never have its agent do something", () => {
  const member = { isAnothers: (chat: string) => chat === 'theirs' }
  const acts = (method: string, ...chats: string[]) => actsInAnothersChat(method, chats, member)
  expect(acts('agentSession.history', 'theirs')).toBe(false)
  expect(acts('agentSession.send', 'theirs')).toBe(true)
  expect(acts('agentSession.respondToApproval', 'mine', 'theirs')).toBe(true)
  expect(acts('agentSession.somethingNew', 'theirs')).toBe(true)
  expect(acts('agentSession.send', 'mine')).toBe(false)
})
