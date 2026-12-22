// Orca Team: each person's own GitHub account over Orca's RPC. Everyone manages only their own.
import { defineMethod } from '../../runtime/rpc/core'
import { TeamGithubConnectParams } from '../../../shared/rpc-contract/team/team-admin-params'
import { withActor } from './team-runtime'

export const TEAM_GITHUB_METHODS = [
  defineMethod({
    name: 'team.github.status',
    permission: 'workspace',
    share: 'not-shared',
    params: null,
    handler: async (_params, ctx) => withActor(ctx, (team, actor) => team.github.status(actor))
  }),
  defineMethod({
    name: 'team.github.connect',
    permission: 'workspace',
    share: 'not-shared',
    params: TeamGithubConnectParams,
    handler: async (params, ctx) =>
      withActor(ctx, (team, actor) => team.github.connect(actor, params.token))
  }),
  defineMethod({
    name: 'team.github.disconnect',
    permission: 'workspace',
    share: 'not-shared',
    params: null,
    handler: async (_params, ctx) =>
      withActor(ctx, async (team, actor) => {
        await team.github.disconnect(actor)
        return { connected: false }
      })
  })
]
