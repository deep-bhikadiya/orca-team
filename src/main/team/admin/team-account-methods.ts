// Orca Team: a signed-in person's own account over RPC. Every role may call these; they only ever
// act on the caller.
import { bindStructuredAgentSessionStream } from '../../runtime/rpc/methods/structured-sessions/subscriptions/structured-agent-session-status-stream'
import { TeamChangePasswordParams } from '../../../shared/rpc-contract/team/team-account-params'
import { defineTeamMethod, defineTeamStreamingMethod } from './team-method-callers'
import {
  callerTeamDeviceId,
  requireTeamRuntime,
  resolveTeamActor,
  signedOutDeviceId
} from './team-runtime'

export const TEAM_ACCOUNT_METHODS = [
  defineTeamMethod({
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
  defineTeamMethod({
    name: 'team.account.signOut',
    permission: 'workspace',
    share: 'not-shared',
    params: null,
    handler: async (_params, ctx) => {
      const team = requireTeamRuntime()
      const actor = await resolveTeamActor(team, ctx.callerScope)
      const deviceId = signedOutDeviceId(team, ctx.callerScope)
      if (!deviceId) {
        throw new Error('Only a signed-in browser or device can sign out.')
      }
      await team.account.signOut(actor, deviceId)
      return { signedOut: true }
    }
  }),
  // What changed in the caller's own access, first what they missed and then as it happens.
  defineTeamStreamingMethod({
    name: 'team.account.watchAccess',
    permission: 'workspace',
    share: 'not-shared',
    params: null,
    handler: async (_params, ctx, emit) => {
      const team = requireTeamRuntime()
      const actor = await resolveTeamActor(team, ctx.callerScope)
      let stop = (): void => {}
      const stream = bindStructuredAgentSessionStream(
        ctx,
        `teamAccess:${ctx.connectionId ?? 'local'}:${ctx.requestId ?? ''}`,
        () => stop()
      )
      if (!stream.isClosed()) {
        stop = team.notices.watch(actor.id, emit)
      }
    }
  })
]
