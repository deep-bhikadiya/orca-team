import { expect, it, vi } from 'vitest'
import type { AutomationRun } from '../../../shared/automations/history/automation-run'
import { closeEarlierStuckRunTerminals } from './hook-review-blocked-run-terminals'
import { runOwnHandle } from './runtime-run-terminal-retention'

vi.mock('./runtime-run-terminal-retention', () => ({ runOwnHandle: vi.fn() }))

const run = (id: string, createdAt: number, error: string | null): AutomationRun =>
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the function reads only these fields.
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
      // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the function uses only these members.
      runtime: {
        parts: {
          views: { readTerminalClientUse: (id: string) => (id === 'used' ? 'used' : 'unused') },
          input: {
            waitForTerminal: async (handle: string) => ({
              satisfied: false,
              ...(handle === 'went-on' ? {} : { blockedReason: 'agent-trust-workspace' })
            })
          },
          tabClose: { closeTerminal }
        }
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
