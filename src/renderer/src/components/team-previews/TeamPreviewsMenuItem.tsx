import React from 'react'
import { MonitorPlay } from 'lucide-react'
import { DropdownMenuItem } from '@/components/ui/dropdown-menu'
import { useTranslate } from '@/i18n/use-translate'
import type { Repo } from '../../../../shared/repository/repo-types'
import { useProjectTeamHost } from '../team-projects/use-project-team-host'
import { requestTeamPreviews } from './team-previews-request'

/** For everyone in the project, on a team server that can show running apps. */
export function TeamPreviewsMenuItem({
  repo,
  hostRepos,
  name
}: {
  repo: Repo
  hostRepos?: ReadonlyMap<string, Repo>
  name: string
}): React.JSX.Element | null {
  const t = useTranslate()
  const found = useProjectTeamHost(repo, hostRepos, (me) => me.previewsApps === true)
  if (!found) {
    return null
  }
  return (
    <DropdownMenuItem
      onSelect={() =>
        requestTeamPreviews({ target: found.host.target, projectId: found.projectId, name })
      }
    >
      <MonitorPlay className="size-3.5" />
      {t('team.previews.menu', 'Preview App')}
    </DropdownMenuItem>
  )
}
