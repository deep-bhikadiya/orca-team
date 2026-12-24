import { expect, it } from 'vitest'
import { agentSessionWriteNoticeParts } from '../agent-session/failures/agent-session-refusal-notice'
import { structuredAgentSessionSendEvidence } from '../agent-session/requests/structured-agent-session-send-evidence'

it('a message the team server refuses reads as not sent, never as maybe sent', () => {
  const evidence = structuredAgentSessionSendEvidence({
    kind: 'thrown',
    error: new Error("This is another person's session. Ask a team admin for access."),
    rpcCode: 'forbidden'
  })
  // The words go back into the box they were typed in, with this below them.
  expect(evidence.kind).toBe('not-recorded')
  const told =
    evidence.kind === 'not-recorded' &&
    agentSessionWriteNoticeParts(evidence.failure, 'composer-send')
  expect(told).toEqual(['notDoneSend'])
})
