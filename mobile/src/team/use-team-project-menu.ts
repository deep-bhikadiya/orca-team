// Orca Team: a workspace's menu leads to its project's previews and, for those who may, its people.
import { Users } from 'lucide-react-native'
import { LOCAL_EXECUTION_HOST_ID } from '../../../src/shared/execution-host/execution-host'
import { isThreadHomeWorktree } from '../../../src/shared/folder-workspaces/thread-home-worktree'
import { folderIdOfSelector } from '../../../src/shared/workspace/identity/workspace-scope'
import type { ActionSheetAction } from '../components/sheets/ActionSheetModal'
import type { HostScreenController } from '../host-screen/use-host-screen-controller'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import type { useWorkspaceServer } from '../worktree/execution-hosts/workspace-server'
import type { Worktree } from '../worktree/workspace-list/workspace-list-types'
import { teamProjectHref } from './team-routes'
import { teamAllows, teamFolderProjectId, useTeamMe } from './use-team'

export function useTeamProjectMenu({
  controller,
  row,
  server,
  close
}: {
  controller: HostScreenController
  row: Worktree | null
  server: ReturnType<typeof useWorkspaceServer>
  close: () => void
}): ActionSheetAction[] {
  const { actions, client, connState, hostId } = controller
  const t = useMobileTranslation()
  const connected = (server.server?.state ?? connState) === 'connected'
  const { data: me } = useTeamMe(
    {
      hostId,
      client: server.server ? server.server.client : client,
      exec: server.routeHost ?? LOCAL_EXECUTION_HOST_ID
    },
    row !== null && server.routeHost !== null && connected
  )
  if (!row || !me || !connected || server.routeHost === null) {
    return []
  }
  // Nobody chooses who opens a chat without a project.
  const people = teamAllows(me, 'access.projects.manage') && !isThreadHomeWorktree(row)
  if (!people && !me.previewsApps && !me.linksRepositories) {
    return []
  }
  const folderId = folderIdOfSelector(row.worktreeId)
  const project = folderId === undefined ? row.repoId : teamFolderProjectId(folderId)
  if (!project) {
    return []
  }
  const executionHost = server.routeHost
  return [
    {
      id: 'teamProject',
      group: 'open',
      label: people
        ? me.previewsApps
          ? t('team.phone.peopleAndPreviews', 'People and previews')
          : t('settings.team.people', 'People')
        : me.previewsApps
          ? t('team.previews.list', 'Previews')
          : t('team.projectGithub.menu', 'GitHub repositories'),
      icon: Users,
      navigates: true,
      onPress: () => {
        actions.navigateFromHostList(
          teamProjectHref({ hostId, executionHost }, project, row.repo || row.displayName)
        )
        close()
      }
    }
  ]
}
