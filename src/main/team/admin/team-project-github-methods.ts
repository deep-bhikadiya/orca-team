// Orca Team: the GitHub repositories of a project over Orca's RPC. Who may see and change them is settled in
// ProjectRepositories.
import {
  TeamProjectGithubAddParams,
  TeamProjectGithubListParams,
  TeamProjectGithubRemoveParams
} from '../../../shared/rpc-contract/team/team-admin-params'
import type { ProjectRepositories } from '../github/project-repositories'
import { TeamAdminError } from './team-admin-service'
import { defineTeamMethod } from './team-method-callers'
import { withActor, type TeamRuntime } from './team-runtime'

function repositoriesOf(team: TeamRuntime): ProjectRepositories {
  if (!team.repositories) {
    throw new TeamAdminError(
      'forbidden',
      'Projects are linked to GitHub only on a server with separate accounts on.'
    )
  }
  return team.repositories
}

export const TEAM_PROJECT_GITHUB_METHODS = [
  defineTeamMethod({
    name: 'team.projects.github.list',
    permission: 'workspace',
    share: 'not-shared',
    params: TeamProjectGithubListParams,
    handler: async ({ projectId }, ctx) =>
      withActor(ctx, (team, actor) => repositoriesOf(team).view(actor, projectId))
  }),
  defineTeamMethod({
    name: 'team.projects.github.add',
    permission: 'workspace',
    share: 'not-shared',
    params: TeamProjectGithubAddParams,
    handler: async ({ projectId, fullName }, ctx) =>
      withActor(ctx, async (team, actor) => {
        const repositories = repositoriesOf(team)
        await repositories.link(actor, projectId, fullName)
        return repositories.view(actor, projectId)
      })
  }),
  defineTeamMethod({
    name: 'team.projects.github.remove',
    permission: 'workspace',
    share: 'not-shared',
    params: TeamProjectGithubRemoveParams,
    handler: async ({ projectId, repoId }, ctx) =>
      withActor(ctx, async (team, actor) => {
        const repositories = repositoriesOf(team)
        await repositories.unlink(actor, projectId, repoId)
        return repositories.view(actor, projectId)
      })
  })
]
