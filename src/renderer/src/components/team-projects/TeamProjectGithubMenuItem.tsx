import React from 'react'
import { Github } from 'lucide-react'
import { DropdownMenuItem } from '@/components/ui/dropdown-menu'
import { useTranslate } from '@/i18n/use-translate'
import type { Repo } from '../../../../shared/repository/repo-types'
import { requestProjectPeople } from './project-people-request'
import { useProjectTeamHost } from './use-project-team-host'

/** For everyone in the project, on a team server where projects have accounts of their own. */
export function TeamProjectGithubMenuItem({
  repo,
  hostRepos,
  name
}: {
  repo: Repo
  hostRepos?: ReadonlyMap<string, Repo>
  name: string
}): React.JSX.Element | null {
  const t = useTranslate()
  const found = useProjectTeamHost(repo, hostRepos, (me) => me.linksRepositories === true)
  if (!found) {
    return null
  }
  return (
    <DropdownMenuItem
      onSelect={() => requestProjectPeople(repo.id, { ...found, name, dialog: 'github' })}
    >
      <Github className="size-3.5" />
      {t('team.projectGithub.menu', 'GitHub repositories')}
    </DropdownMenuItem>
  )
}
