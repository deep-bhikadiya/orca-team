// Orca Team: which AI models, effort levels and speeds members may use with each agent.
import { optionCatalogAgent } from '../agent-session/options/option-catalog-agent'

/** A model with the name that whoever allowed it saw: a server that can't list it still knows what to call it. */
export type TeamLimitModel = { id: string; label: string }

/** What is allowed. A part that is missing isn't limited. */
export type TeamAgentLimit = {
  models?: readonly TeamLimitModel[]
  /** Besides the agent's own levels, `ultracode`, which Claude's chats offer beside them. */
  efforts?: readonly string[]
  /** Besides the standard speed, which always stays allowed. Empty where that is the only one. */
  speeds?: readonly TeamLimitModel[]
}

export const limitsAnything = ({ models, efforts, speeds }: TeamAgentLimit): boolean =>
  Boolean(models || efforts || speeds)

/** By agent. An agent that is missing isn't limited. */
export type TeamAgentLimits = Readonly<Record<string, TeamAgentLimit>>

export const ULTRACODE = 'ultracode'

export function limitOf(
  limits: TeamAgentLimits | undefined,
  agent: string
): TeamAgentLimit | undefined {
  const key = optionCatalogAgent(agent)
  return limits && Object.hasOwn(limits, key) ? limits[key] : undefined
}

/** What stands for a model or a level that nobody picked. */
export const isNotPicked = (value: string | undefined): boolean =>
  !value?.trim() || value.trim().toLowerCase() === 'default'
