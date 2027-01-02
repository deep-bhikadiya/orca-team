// Orca Team: what members may use with each agent, over RPC. The owner and admins read and change it.
import { TeamAgentLimitParams } from '#shared/rpc-contract/team/team-agent-limit-params'
import { defineTeamMethod } from '../admin/team-method-callers'
import { withActor } from '../admin/team-runtime'

export const AGENT_LIMIT_METHODS = [
  defineTeamMethod({
    name: 'team.agentLimits.get',
    permission: 'workspace',
    share: 'not-shared',
    params: null,
    handler: async (_params, ctx) =>
      withActor(ctx, async (team, actor) => ({ limits: await team.agentLimits.get(actor) }))
  }),
  defineTeamMethod({
    name: 'team.agentLimits.set',
    permission: 'workspace',
    share: 'not-shared',
    params: TeamAgentLimitParams,
    handler: async (params, ctx) => {
      // A program on the server counts as the owner elsewhere, and a member's agent is one.
      if (!ctx.callerScope || ctx.callerScope.kind === 'owner') {
        throw new Error('Change these limits from a signed-in app, browser or phone.')
      }
      return withActor(ctx, async (team, actor) => ({
        limits: await team.agentLimits.set(actor, params)
      }))
    }
  })
]
