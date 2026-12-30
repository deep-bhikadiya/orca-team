// Orca Team: people's profile pictures and who made each workspace, over Orca's RPC. Every role may call
// these; each answer holds only what the caller may see.
import { randomUUID } from 'node:crypto'
import {
  TeamPicturesReadParams,
  TeamSetPictureParams,
  TeamWorkspacesDescribeParams
} from '#shared/rpc-contract/team/team-people-params'
import { describeTeamWorkspaces } from '../attribution/team-workspaces'
import { defineTeamMethod } from './team-method-callers'
import { isTeamPicture, readTeamPictures } from './team-pictures'
import { withActor } from './team-runtime'

export const TEAM_PEOPLE_METHODS = [
  defineTeamMethod({
    name: 'team.account.setPicture',
    permission: 'workspace',
    share: 'not-shared',
    params: TeamSetPictureParams,
    handler: async ({ jpeg }, ctx) =>
      withActor(ctx, async (team, actor) => {
        if (!isTeamPicture(jpeg)) {
          throw new Error("Orca can't use that picture. Try another one.")
        }
        const version = randomUUID()
        await team.store.setUserPicture(actor.id, { version, jpeg })
        return { version }
      })
  }),
  defineTeamMethod({
    name: 'team.account.removePicture',
    permission: 'workspace',
    share: 'not-shared',
    params: null,
    handler: async (_params, ctx) =>
      withActor(ctx, async (team, actor) => {
        await team.store.removeUserPicture(actor.id)
        return { removed: true }
      })
  }),
  defineTeamMethod({
    name: 'team.pictures.read',
    permission: 'workspace',
    share: 'not-shared',
    params: TeamPicturesReadParams,
    handler: async ({ people }, ctx) =>
      withActor(ctx, async (team, actor) => ({
        pictures: await readTeamPictures(team, actor, people)
      }))
  }),
  defineTeamMethod({
    name: 'team.workspaces.describe',
    permission: 'workspace',
    share: 'not-shared',
    params: TeamWorkspacesDescribeParams,
    handler: async (params, ctx) =>
      withActor(ctx, async (team, actor) => ({
        workspaces: describeTeamWorkspaces(team.directory, ctx.runtime, actor, params.workspaces)
      }))
  })
]
