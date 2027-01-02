// Orca Team: gives Claude the limits of whoever wrote the message it gets, so the subagents it starts and the
// models it changes to by itself keep to them as well. Other agents have no setting for that.
import type { AgentSessionExecutionOptions } from '#shared/agent-session/options/protocol/agent-session-execution-options'
import { ULTRACODE, type TeamAgentLimit } from '#shared/team/agent-limits'
import { keptClaudeAgentRelay } from '../../claude/relay/claude-kept-agent-connection'
import type { ClaudeSession } from '../../claude/structured/claude-structured-session-state'
import {
  claudeTakesFlagSettings,
  setClaudeStructuredOption
} from '../../claude/structured/launch/claude-structured-options'
import { keptCliRefusedFlagSettings } from '../../claude/relay/claude-kept-permission'
import { activeTeamDirectory } from '../authz/team-directory'
import { limitsOfMessage } from './chat-limits'

/** What each Claude was last told. */
const told = new WeakMap<ClaudeSession, string>()

/** Ahead of the model and the level, which Claude checks against these. */
export async function applyLimitsToClaude(
  session: ClaudeSession,
  input: { sessionId: string; clientMessageId: string },
  timeoutMs: number | undefined
): Promise<void> {
  const message = limitsOfMessage(input)
  if (!message) {
    return
  }
  const { limit } = message
  const fallback = session.modelFallback
  if (fallback && limit?.models && !limit.models.some(({ id }) => id === fallback.model)) {
    // Then the allowed model is sent again, though it was sent before.
    session.modelFallback = { ...fallback, picked: true }
  }
  const settings = settingsFor(limit)
  const wanted = JSON.stringify(settings)
  // One that ran on through a restart of the server may still have limits from before it.
  const before =
    told.get(session) ??
    (keptClaudeAgentRelay(session.connection) ? null : JSON.stringify(settingsFor(undefined)))
  if (before === wanted || !(await claudeTakesFlagSettings(session))) {
    return
  }
  try {
    await session.connection.applyFlagSettings(settings, { timeoutMs })
    told.set(session, wanted)
    session.appliedInputOptions.delete('model')
  } catch (error) {
    // The message itself is within the limits all the same: its model and level go along with it.
    console.warn('[team] could not tell Claude the limits on its models:', error)
  }
}

/** For a compact command. It brings no choices along, so it would run at the speed of the message before it. */
export function standardSpeedFirst(
  session: ClaudeSession,
  { executionOptions }: { executionOptions?: AgentSessionExecutionOptions },
  timeoutMs: number | undefined
): (() => Promise<{ steers: false }>) | undefined {
  if (
    !activeTeamDirectory() ||
    executionOptions?.fastMode !== 'false' ||
    session.appliedInputOptions.get('fastMode') === 'false'
  ) {
    return undefined
  }
  return async () => {
    if (await claudeTakesFlagSettings(session)) {
      await setClaudeStructuredOption(
        session,
        { key: 'fastMode', value: 'false' },
        timeoutMs
      ).catch((error: unknown) => keptCliRefusedFlagSettings(session, error))
    }
    return { steers: false }
  }
}

function settingsFor(limit: TeamAgentLimit | undefined) {
  return {
    availableModels: limit?.models?.map(({ id }) => id) ?? null,
    enforceAvailableModels: limit?.models ? true : null,
    maxEffortLevel: limit?.efforts ? highest(limit.efforts) : null
  }
}

const LEVELS = ['low', 'medium', 'high', 'xhigh', 'max'] as const

/** Ultracode counts as the level that it runs on. */
const highest = (efforts: readonly string[]): (typeof LEVELS)[number] | null =>
  LEVELS.findLast(
    (level) => efforts.includes(level) || (level === 'xhigh' && efforts.includes(ULTRACODE))
  ) ?? null
