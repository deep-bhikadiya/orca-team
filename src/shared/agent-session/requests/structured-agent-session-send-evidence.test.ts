import { describe, expect, it } from 'vitest'
import { structuredAgentSessionSendEvidence } from './structured-agent-session-send-evidence'

describe('a send the team server refuses', () => {
  it('was not sent, so the text goes back to its writer', () => {
    const answer = { kind: 'thrown', error: new Error('refused'), rpcCode: 'forbidden' } as const
    expect(structuredAgentSessionSendEvidence(answer).kind).toBe('not-recorded')
  })
})
