// Orca Team: from a workspace on a team server to the previews of the project it belongs to.
import { toast } from 'sonner'
import { isWebClientLocation } from '@/app-shell/platform/web-client-location'
import { translate } from '@/i18n/i18n'
import { openSystemHttpLink } from '@/lib/browser/navigation/http-link-routing'
import { isTeamMemberHost } from '@/runtime/team/team-admins-only'
import { useAppStore } from '@/store'
import { readRuntimeHostStatusEntry } from '@/store/slices/runtime-status/views/runtime-status-owner'
import { BROWSER_SCREENCAST_RUNTIME_CAPABILITY } from '../../../../shared/browser/runtime/browser-runtime-capabilities'
import type { RuntimeClientTarget } from '../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { folderWorkspaceKey } from '../../../../shared/workspace/identity/workspace-scope'
import { TEAM_PREVIEW_NAME } from '#shared/team/team-previews'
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

/** A member can't use the server's network, so without a browser on the server only a preview shows its ports. */
export const opensPortsOnlyAsPreviews = (target: RuntimeClientTarget): boolean =>
  target.kind === 'environment' &&
  isTeamMemberHost(target) &&
  !readRuntimeHostStatusEntry(target.environmentId)?.status?.capabilities?.includes(
    BROWSER_SCREENCAST_RUNTIME_CAPABILITY
  )

/** On a server without a web address for previews, their own links look like localhost ones. */
function isPreviewLink(url: string): boolean {
  const [, name] = /^([^.]+)\.localhost$/.exec(new URL(url).hostname) ?? []
  return !!name && (name.startsWith('preview-') || TEAM_PREVIEW_NAME.test(name))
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
  if (isPreviewLink(url)) {
    await openSystemHttpLink(url)
    return true
  }
  const me = await readTeamMe(target).catch(() => null)
  if (!me?.previewsApps) {
    if (target.kind === 'local' || me?.user.role !== 'member') {
      return false
    }
    // The server would refuse the forward, and the reason given for that is the connection.
    toast.error(translate('team.previews.cantOpenPort', "Couldn't open port {{port}}", { port }), {
      description: translate(
        'team.previews.cantOpenPortWhy',
        "This server can't show previews yet, and only team admins can forward its ports."
      )
    })
    return true
  }
  const { pathname, search, hash } = new URL(url)
  requestWorkspacePreviews(target, worktreeId, { port, path: pathname + search + hash })
  return true
}
