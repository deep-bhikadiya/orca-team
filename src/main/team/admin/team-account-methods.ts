// Orca Team: a signed-in person's own account over RPC. Every role may call these; they only ever
// act on the caller.
import type { RpcCallerScope } from '../../runtime/rpc/callers/rpc-caller-scope'
import { defineMethod } from '../../runtime/rpc/core'
import { TeamChangePasswordParams } from '../../../shared/rpc-contract/team/team-account-params'
import { callerTeamDeviceId, requireTeamRuntime, resolveTeamActor } from './team-runtime'

/** A device paired the old way has no link, so it signs out as itself. */
function pairedDeviceId(scope: RpcCallerScope | undefined): string | undefined {
  return scope?.kind === 'runtime-paired' ? scope.teamDeviceIds?.[0] : undefined
}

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
  }),
  defineMethod({
    name: 'team.account.signOut',
    permission: 'workspace',
    share: 'not-shared',
    params: null,
    handler: async (_params, ctx) => {
      const team = requireTeamRuntime()
      const actor = await resolveTeamActor(team, ctx.callerScope)
      const deviceId = callerTeamDeviceId(team, ctx.callerScope) ?? pairedDeviceId(ctx.callerScope)
      if (!deviceId) {
        throw new Error('Only a signed-in browser or device can sign out.')
      }
      await team.account.signOut(actor, deviceId)
      return { signedOut: true }
    }
  })
]
