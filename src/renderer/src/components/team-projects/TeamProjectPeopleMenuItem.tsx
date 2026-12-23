import React from 'react'
import { Users } from 'lucide-react'
import { DropdownMenuItem } from '@/components/ui/dropdown-menu'
import { useTranslate } from '@/i18n/use-translate'
import type { Repo } from '../../../../shared/repository/repo-types'
import { teamAllows } from '../settings/team/team-client'
import { requestProjectPeople } from './project-people-request'
import { useProjectTeamHost } from './use-project-team-host'

/** Only for people who choose members' projects, and only on a team server. */
export function TeamProjectPeopleMenuItem({
  repo,
  hostRepos,
  name
}: {
  repo: Repo
  hostRepos?: ReadonlyMap<string, Repo>
  name: string
}): React.JSX.Element | null {
  const t = useTranslate()
  const found = useProjectTeamHost(repo, hostRepos, (me) =>
    teamAllows(me, 'access.projects.manage')
  )
  if (!found) {
    return null
  }
  return (
    <DropdownMenuItem
      onSelect={() => requestProjectPeople(repo.id, { ...found, name, dialog: 'people' })}
    >
      <Users className="size-3.5" />
      {t('team.projectPeople.menu', 'People')}
    </DropdownMenuItem>
  )
}
