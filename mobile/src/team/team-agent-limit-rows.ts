// Orca Team: what can be ticked for an agent, with the names that the phone's chats use.
import type { AgentSessionModelOption } from '../../../src/shared/agent-session/options/model-catalog/agent-session-model-option'
import { nativeChatSessionChoiceLabel } from '../../../src/shared/native-chat/input/session-options/native-chat-session-option-labels'
import {
  limitEffortRows,
  limitModelRows,
  limitSpeedRows,
  type LimitRow
} from '../../../src/shared/team/agent-limit-rows'
import type { TeamAgentLimit } from '../../../src/shared/team/agent-limits'
import type { Translate } from '../i18n/mobile-i18n'
import { mobileNativeChatSessionOptionSay } from '../session/native-chat/input/session-options/native-chat-session-option-copy'

/** Levels are named as in a chat's picker, also while the agent's own list isn't there. */
export function agentLimitRows(
  agent: string,
  listed: readonly AgentSessionModelOption[],
  limit: TeamAgentLimit | undefined,
  t: Translate
): { models: LimitRow[]; efforts: LimitRow[]; speeds: LimitRow[] } {
  const say = mobileNativeChatSessionOptionSay(t)
  return {
    models: limitModelRows(listed, limit),
    efforts: limitEffortRows(listed, limit).map((row) => ({
      ...row,
      label: nativeChatSessionChoiceLabel({ value: row.id, label: row.label }, say, 'effort')
    })),
    speeds: limitSpeedRows(agent, listed, limit)
  }
}
