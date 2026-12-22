// Orca Team: a signed-in person's own account over RPC. Every role may call these; they only ever
// act on the caller.
import { defineMethod } from '../../runtime/rpc/core'
import { TeamChangePasswordParams } from '../../../shared/rpc-contract/team/team-account-params'
import { callerTeamDeviceId, requireTeamRuntime, resolveTeamActor } from './team-runtime'

export const TEAM_ACCOUNT_METHODS = [
  defineMethod({
    name: 'team.account.changePassword',
    permission: 'workspace',
    share: 'not-shared',
    params: TeamChangePasswordParams,
    handler: async (params, ctx) => {
      const team = requireTeamRuntime()
      const actor = await resolveTeamActor(team, ctx.callerScope)
      await team.account.changePassword(actor, params, callerTeamDeviceId(team, ctx.callerScope))
      return { changed: true }
    }
  })
]
