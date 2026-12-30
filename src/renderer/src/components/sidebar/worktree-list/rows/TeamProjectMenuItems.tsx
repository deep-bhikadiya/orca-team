import React from 'react'
import type { Repo } from '#shared/repository/repo-types'
import { TeamPreviewsMenuItem } from '@/components/team-previews/TeamPreviewsMenuItem'
import { TeamProjectGithubMenuItem } from '@/components/team-projects/TeamProjectGithubMenuItem'
import { TeamProjectPeopleMenuItem } from '@/components/team-projects/TeamProjectPeopleMenuItem'

/** What a team server offers for a project, in the menu of the project and of its workspaces. */
export function TeamProjectMenuItems(props: {
  repo: Repo
  hostRepos?: ReadonlyMap<string, Repo>
  name: string
}): React.JSX.Element {
  return (
    <>
      <TeamProjectPeopleMenuItem {...props} />
      <TeamProjectGithubMenuItem {...props} />
      <TeamPreviewsMenuItem {...props} />
    </>
  )
}
