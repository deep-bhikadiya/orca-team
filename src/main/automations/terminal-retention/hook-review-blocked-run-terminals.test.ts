import { expect, it, vi } from 'vitest'
import type { AutomationRun } from '../../../shared/automations/history/automation-run'
import { runOwnHandle } from '../launch/automation-terminal-launch'
import { closeEarlierStuckRunTerminals } from './hook-review-blocked-run-terminals'

vi.mock('../launch/automation-terminal-launch', () => ({ runOwnHandle: vi.fn() }))

const run = (id: string, createdAt: number, error: string | null): AutomationRun =>
  // SAFETY: the function reads only these fields.
  // oxlint-disable-next-line typescript/consistent-type-assertions
  ({
    id,
    automationId: 'a',
    createdAt,
    error,
    status: 'dispatch_failed',
    terminalPtyId: id
  }) as AutomationRun

it('closes earlier runs that still ask about the folder, and none that a person used or that went on', async () => {
  const asks = 'Automation agent is blocked: agent-trust-workspace.'
  const latest = run('latest', 9, null)
  const runs = [
    run('stuck', 1, asks),
    run('used', 2, asks),
    run('went-on', 3, asks),
    run('working', 4, 'Automation agent is blocked: agent-interactive-prompt.'),
    latest
  ]
  vi.mocked(runOwnHandle).mockImplementation((_runtime, { id }) => id ?? null)
  const closeTerminal = vi.fn(async () => {})
  const markDispatchResult = vi.fn(async () => latest)
  await closeEarlierStuckRunTerminals(
    {
      store: { listAutomationRuns: () => runs },
      // SAFETY: the function uses only these members.
      // oxlint-disable-next-line typescript/consistent-type-assertions
      runtime: {
        readTerminalClientUse: (id: string) => (id === 'used' ? 'used' : 'unused'),
        waitForTerminal: async (handle: string) => ({
          satisfied: false,
          ...(handle === 'went-on' ? {} : { blockedReason: 'agent-trust-workspace' })
        }),
        closeTerminal
      } as unknown as Parameters<typeof closeEarlierStuckRunTerminals>[0]['runtime'],
      markDispatchResult
    },
    latest
  )
  expect(closeTerminal.mock.calls).toEqual([['stuck']])
  expect(markDispatchResult).toHaveBeenCalledWith(
    expect.objectContaining({ runId: 'stuck', terminalPtyId: null })
  )
})
