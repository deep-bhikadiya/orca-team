import type {
  AutomationDispatchResult,
  AutomationRun
} from '../../../shared/automations/history/automation-run'
import { automationRunRecency } from '../../../shared/automations/history/automation-session-reuse'
import type { SessionTabClosingPart } from '../../runtime/session-lifecycle/close/session-tab-closing-part'
import type { TerminalViewsPart } from '../../runtime/terminal/view/terminal-views-part'
import type { Store } from '../../persistence/loading-store/store'
import { runOwnHandle, type RunOwnHandleRuntime } from './runtime-run-terminal-retention'
import {
  AGENT_HOOKS_REVIEW_BLOCKED_ERROR,
  blockedRunError,
  type AutomationRunTerminalHost
} from '../observation/runtime-terminal-run-observer'

type HookReviewTerminalHost = RunOwnHandleRuntime & {
  parts: {
    input: AutomationRunTerminalHost['parts']['input']
    tabClose: Pick<SessionTabClosingPart, 'closeTerminal'>
    views: Pick<TerminalViewsPart, 'readTerminalClientUse'>
  }
}

/** Questions an agent asks before it starts, by the error their runs end with. */
const STARTUP_QUESTIONS: ReadonlyMap<string | null | undefined, string> = new Map([
  [AGENT_HOOKS_REVIEW_BLOCKED_ERROR, 'agent-hooks-review-prompt'],
  [blockedRunError('agent-trust-workspace'), 'agent-trust-workspace'],
  [blockedRunError('agent-startup-menu-prompt'), 'agent-startup-menu-prompt']
])

async function isStillAsking(
  runtime: HookReviewTerminalHost,
  handle: string,
  question: string | undefined
): Promise<boolean> {
  try {
    const wait = await runtime.parts.input.waitForTerminal(handle, {
      condition: 'tui-idle',
      timeoutMs: 250
    })
    return question !== undefined && wait.blockedReason === question
  } catch {
    return false
  }
}

/** Earlier runs that never started wait for the same answer; keep only the newest stuck tab per automation. */
export async function closeEarlierStuckRunTerminals(
  deps: {
    store: Pick<Store, 'listAutomationRuns'>
    runtime: HookReviewTerminalHost
    markDispatchResult: (result: AutomationDispatchResult) => Promise<AutomationRun>
  },
  latest: AutomationRun
): Promise<void> {
  const { runtime } = deps
  const stale = deps.store
    .listAutomationRuns(latest.automationId)
    .filter(
      (run) =>
        STARTUP_QUESTIONS.has(run.error) && automationRunRecency(run) < automationRunRecency(latest)
    )
  for (const run of stale) {
    // Leave a pane that now holds another process, may have been used, or moved past the prompt.
    const handle = runOwnHandle(runtime, run)
    if (
      !handle ||
      !run.terminalPtyId ||
      runtime.parts.views.readTerminalClientUse(run.terminalPtyId) !== 'unused' ||
      !(await isStillAsking(runtime, handle, STARTUP_QUESTIONS.get(run.error)))
    ) {
      continue
    }
    try {
      await runtime.parts.tabClose.closeTerminal(handle)
      await deps.markDispatchResult({
        runId: run.id,
        status: run.status,
        error: run.error,
        terminalSessionId: null,
        terminalPaneKey: null,
        terminalPtyId: null
      })
    } catch (error) {
      console.warn('[automations] could not close a run stuck at a question:', error)
    }
  }
}
