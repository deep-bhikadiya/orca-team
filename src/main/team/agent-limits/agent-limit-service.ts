// Orca Team: who may change what members use with each agent, and what the activity log says of it.
import { allowsTheSame } from '#shared/team/agent-limit-draft'
import {
  limitOf,
  limitsAnything,
  type TeamAgentLimit,
  type TeamAgentLimits
} from '#shared/team/agent-limits'
import { optionCatalogAgent } from '#shared/agent-session/options/option-catalog-agent'
import { TeamAdminError } from '../admin/team-admin-service'
import type { TeamStoreRemote } from '../store/team-store-ops'
import type { TeamUser } from '../store/team-store-types'
import { agentLimitSetting, savedAgentLimits } from './saved-agent-limits'

export class AgentLimitService {
  constructor(private readonly deps: { store: TeamStoreRemote; reloadDirectory: () => void }) {}

  async get(actor: TeamUser): Promise<TeamAgentLimits> {
    await this.requireManager(actor)
    return savedAgentLimits(await this.deps.store.listSettings())
  }

  async set(
    actor: TeamUser,
    change: { agent: string; limit: TeamAgentLimit | null; was?: TeamAgentLimit | null }
  ): Promise<TeamAgentLimits> {
    const agent = optionCatalogAgent(change.agent)
    const saved = limitOf(await this.get(actor), agent)
    if (change.was !== undefined && !allowsTheSame(saved, change.was ?? undefined)) {
      throw new TeamAdminError(
        'invalid_argument',
        'Somebody else changed these limits just now. Look at them again, then make your change.'
      )
    }
    const { models, efforts, speeds } = change.limit ?? {}
    await this.deps.store.setSetting(
      agentLimitSetting(agent),
      limitsAnything({ models, efforts, speeds }) ? { models, efforts, speeds } : null,
      actor.id
    )
    await this.deps.store.appendAudit({
      actorUserId: actor.id,
      action: 'agents.limits.changed',
      targetType: 'agent',
      targetId: agent,
      detail: {
        agent,
        ...(models ? { models: models.map(({ id, label }) => label || id) } : {}),
        ...(efforts ? { efforts } : {}),
        ...(speeds ? { speeds: speeds.map(({ id, label }) => label || id) } : {})
      }
    })
    this.deps.reloadDirectory()
    return this.get(actor)
  }

  private async requireManager(actor: TeamUser): Promise<void> {
    const allowed =
      actor.status === 'active' &&
      (await this.deps.store.userHasPermission(actor.id, 'team.settings.manage'))
    if (!allowed) {
      throw new TeamAdminError('forbidden', 'You do not have permission to do that.')
    }
  }
}
