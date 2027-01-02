// Orca Team: the speeds that agents offer besides the standard one. Claude and Cursor have Fast, and Codex has
// a list for each model, such as Fast, Ultrafast and Flex.
import type { AgentSessionOptionChoice } from '../agent-session/agent-session-wire'
import type { AgentSessionModelOption } from '../agent-session/options/model-catalog/agent-session-model-option'
import { isFastServiceTier } from '../agent-session/options/model-catalog/structured-agent-session-discovered-model'
import { isNotPicked, type TeamLimitModel } from './agent-limits'

export const FAST: TeamLimitModel = { id: 'fast', label: 'Fast' }

/** Fast has one name for all agents. Codex calls it `priority`. */
export const speedIdOf = (tier: Pick<AgentSessionOptionChoice, 'value' | 'label'>): string => {
  const value = tier.value.trim().toLowerCase()
  return value === 'priority' || isFastServiceTier(tier) ? FAST.id : value
}

/** What a model offers besides the standard speed. */
export function speedsOf({
  serviceTiers,
  supportsFastMode
}: Pick<AgentSessionModelOption, 'serviceTiers' | 'supportsFastMode'>): TeamLimitModel[] {
  const tiers = (serviceTiers ?? []).filter(({ value }) => !isNotPicked(value))
  return tiers.length > 0
    ? tiers.map((tier) => ({ id: speedIdOf(tier), label: tier.label }))
    : supportsFastMode
      ? [FAST]
      : []
}
