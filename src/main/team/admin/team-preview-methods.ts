// Orca Team: previews of running apps over Orca's RPC. Who may see and change them is settled in TeamPreviews.
import { defineMethod } from '../../runtime/rpc/core'
import type { RpcCallerScope } from '../../runtime/rpc/callers/rpc-caller-scope'
import {
  TeamPreviewAudienceParams,
  TeamPreviewListParams,
  TeamPreviewOpenParams,
  TeamPreviewStartParams,
  TeamPreviewStopParams
} from '../../../shared/rpc-contract/team/team-preview-params'
import type { TeamPreviews } from '../previews/team-previews'
import { TeamAdminError } from './team-admin-service'
import { callerTeamDeviceId, withActor, type TeamRuntime } from './team-runtime'

function previewsOf(team: TeamRuntime): TeamPreviews {
  if (!team.previews) {
    throw new TeamAdminError('forbidden', 'Previews need a team server with separate accounts on.')
  }
  return team.previews
}

/** The signed-in app or browser that asks. A call without one counts as the owner's, which is not enough to
 *  show a project to others. */
function deviceOf(team: TeamRuntime, scope: RpcCallerScope | undefined): string {
  const own = scope?.kind === 'runtime-paired' ? scope.teamDeviceIds?.[0] : undefined
  const device = callerTeamDeviceId(team, scope) ?? own
  if (!device) {
    throw new TeamAdminError('forbidden', 'Open previews from a signed-in app or browser.')
  }
  return device
}

export const TEAM_PREVIEW_METHODS = [
  defineMethod({
    name: 'team.previews.list',
    permission: 'workspace',
    share: 'not-shared',
    params: TeamPreviewListParams,
    handler: async ({ projectId }, ctx) =>
      withActor(ctx, (team, actor) => previewsOf(team).list(actor, projectId))
  }),
  defineMethod({
    name: 'team.previews.start',
    permission: 'workspace',
    share: 'not-shared',
    params: TeamPreviewStartParams,
    handler: async ({ projectId, port, audience }, ctx) =>
      withActor(ctx, (team, actor) => {
        deviceOf(team, ctx.callerScope)
        return previewsOf(team).start(actor, projectId, port, audience, { opensOnly: true })
      })
  }),
  defineMethod({
    name: 'team.previews.setAudience',
    permission: 'workspace',
    share: 'not-shared',
    params: TeamPreviewAudienceParams,
    handler: async ({ projectId, previewId, audience }, ctx) =>
      withActor(ctx, (team, actor) => {
        deviceOf(team, ctx.callerScope)
        return previewsOf(team).setAudience(actor, projectId, previewId, audience)
      })
  }),
  defineMethod({
    name: 'team.previews.stop',
    permission: 'workspace',
    share: 'not-shared',
    params: TeamPreviewStopParams,
    handler: async ({ projectId, previewId }, ctx) =>
      withActor(ctx, async (team, actor) => {
        await previewsOf(team).stop(actor, projectId, previewId)
        return { stopped: true }
      })
  }),
  defineMethod({
    name: 'team.previews.open',
    permission: 'workspace',
    share: 'not-shared',
    params: TeamPreviewOpenParams,
    handler: async ({ previewId, startAt }, ctx) =>
      withActor(ctx, async (team, actor) => {
        const viewer = { userId: actor.id, deviceId: deviceOf(team, ctx.callerScope) }
        return { url: await previewsOf(team).open(viewer, previewId, startAt) }
      })
  })
]
