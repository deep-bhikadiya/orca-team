// Chats whose create is still running, by id, with how many creates there are.
export const createsUnderWay = new Map<string, number>()

export function chatIsBeingCreated(sessionId: string): boolean {
  return createsUnderWay.has(sessionId)
}
