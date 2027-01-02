// Orca Team: the saved limits on what members may use with each agent. Each agent has a setting of its own,
// so two admins who change different agents at once don't undo each other.
import { TeamAgentLimitSchema } from '#shared/rpc-contract/team/team-agent-limit-params'
import { limitsAnything, type TeamAgentLimits } from '#shared/team/agent-limits'
import type { TeamSetting } from '../store/team-store-types'

const SETTING = 'agentLimits.'

export const agentLimitSetting = (agent: string): string => SETTING + agent

/** Only `team.agentLimits.set` checks and announces these. */
export const isAgentLimitSetting = (key: string): boolean => key.startsWith(SETTING)

export function savedAgentLimits(
  settings: readonly Pick<TeamSetting, 'key' | 'value'>[]
): TeamAgentLimits {
  return Object.fromEntries(
    settings.flatMap(({ key, value }) => {
      const saved = isAgentLimitSetting(key) ? TeamAgentLimitSchema.safeParse(value) : undefined
      return saved?.success && limitsAnything(saved.data)
        ? [[key.slice(SETTING.length), saved.data]]
        : []
    })
  )
}
