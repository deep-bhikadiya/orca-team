import React from 'react'
import { Users } from 'lucide-react'
import { DropdownMenuItem } from '@/components/ui/dropdown-menu'
import { useTranslate } from '@/i18n/use-translate'
import { isWebClientLocation } from '@/app-shell/platform/web-client-location'
import { getRuntimeTargetHostId } from '@/runtime/rpc/targets/runtime-client-target'
import { getRepoExecutionHostId } from '../../../../shared/execution-host/execution-host'
import type { Repo } from '../../../../shared/repository/repo-types'
import { teamAllows } from '../settings/team/team-client'
import { useTeamHosts } from '../settings/team/use-team-host'
import { requestProjectPeople } from './project-people-request'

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
  const hosts = useTeamHosts(true)
  const copies = hostRepos ? [...hostRepos.values()] : [repo]
  const found = hosts
    .filter((host) => teamAllows(host.me, 'access.projects.manage'))
    .flatMap((host) => {
      const hostId = getRuntimeTargetHostId(host.target)
      // A browser has one server, which every project is on.
      const copy = copies.find(
        (one) => isWebClientLocation() || getRepoExecutionHostId(one) === hostId
      )
      return copy ? [{ host, projectId: copy.id }] : []
    })[0]
  if (!found) {
    return null
  }
  return (
    <DropdownMenuItem onSelect={() => requestProjectPeople(repo.id, { ...found, name })}>
      <Users className="size-3.5" />
      {t('team.projectPeople.menu', 'People')}
    </DropdownMenuItem>
  )
}
