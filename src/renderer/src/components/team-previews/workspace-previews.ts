// Orca Team: from a workspace on a team server to the previews of the project it belongs to.
import { isWebClientLocation } from '@/app-shell/platform/web-client-location'
import { isTeamMemberHost } from '@/runtime/team/team-admins-only'
import { useAppStore } from '@/store'
import type { RuntimeClientTarget } from '../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { folderWorkspaceKey } from '../../../../shared/workspace/identity/workspace-scope'
import { getRepoIdFromWorktreeId } from '../../../../shared/worktree/id'
import { readTeamMe } from '../settings/team/team-client'
import { requestTeamPreviews, type TeamPreviewsRequest } from './team-previews-request'

export function requestWorkspacePreviews(
  target: RuntimeClientTarget,
  worktreeId: string,
  link?: TeamPreviewsRequest['link']
): void {
  const { repos, folderWorkspaces } = useAppStore.getState()
  const projectId = getRepoIdFromWorktreeId(worktreeId)
  const name =
    repos.find((repo) => repo.id === projectId)?.displayName ??
    folderWorkspaces.find((folder) => folderWorkspaceKey(folder.id) === projectId)?.name ??
    ''
  requestTeamPreviews({ target, projectId, name, link })
}

/**
 * Shows the previews for a localhost link of a team server's workspace. False where a forward of the port
 * does it, as for the owner and admins in the desktop app, and on any other server.
 */
export async function previewServerLoopbackLink(
  url: string,
  port: number,
  environmentId: string,
  worktreeId: string | null | undefined
): Promise<boolean> {
  const target: RuntimeClientTarget = isWebClientLocation()
    ? { kind: 'local' }
    : { kind: 'environment', environmentId }
  if (!worktreeId || (target.kind !== 'local' && !isTeamMemberHost(target))) {
    return false
  }
  const me = await readTeamMe(target).catch(() => null)
  if (!me?.previewsApps) {
    return false
  }
  const { pathname, search, hash } = new URL(url)
  requestWorkspacePreviews(target, worktreeId, { port, path: pathname + search + hash })
  return true
}
