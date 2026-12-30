// Orca Team: what each role may do, over RPC. Only the owner reads or changes it.
import { TeamRolePermissionParams } from '../../../shared/rpc-contract/team/team-role-params'
import { defineTeamMethod } from './team-method-callers'
import { requireTeamRuntime, resolveTeamActor } from './team-runtime'

export const TEAM_ROLE_METHODS = [
  defineTeamMethod({
    name: 'team.roles.get',
    permission: 'workspace',
    share: 'not-shared',
    params: null,
    handler: async (_params, ctx) => {
      const team = requireTeamRuntime()
      return { roles: await team.roles.get(await resolveTeamActor(team, ctx.callerScope)) }
    }
  }),
  defineTeamMethod({
    name: 'team.roles.setPermission',
    permission: 'workspace',
    share: 'not-shared',
    params: TeamRolePermissionParams,
    handler: async (params, ctx) => {
      // An unstamped call acts as the owner elsewhere, but may be a plugin's.
      if (!ctx.callerScope) {
        throw new Error('Only the signed-in owner can change what a role may do.')
      }
      const team = requireTeamRuntime()
      const actor = await resolveTeamActor(team, ctx.callerScope)
      return { roles: await team.roles.set(actor, params) }
    }
  })
]
