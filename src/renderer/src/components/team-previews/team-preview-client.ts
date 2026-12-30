// Orca Team: previews of the apps that run in a project, over the team server's RPC.
import { isWebClientLocation } from '@/app-shell/platform/web-client-location'
import { translate } from '@/i18n/i18n'
import { openSystemHttpLink } from '@/lib/browser/navigation/http-link-routing'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import type { RuntimeClientTarget } from '../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import type {
  TeamPreview,
  TeamPreviewAudience,
  TeamPreviews
} from '../../../../shared/team/team-previews'

const TIMEOUT = { timeoutMs: 20_000 }

export const readTeamPreviews = (
  target: RuntimeClientTarget,
  projectId: string
): Promise<TeamPreviews> =>
  callRuntimeRpc<TeamPreviews>(target, 'team.previews.list', { projectId }, TIMEOUT)

export const startTeamPreview = (
  target: RuntimeClientTarget,
  projectId: string,
  port: number,
  audience: TeamPreviewAudience
): Promise<TeamPreview> =>
  callRuntimeRpc<TeamPreview>(target, 'team.previews.start', { projectId, port, audience }, TIMEOUT)

export const setTeamPreviewAudience = (
  target: RuntimeClientTarget,
  projectId: string,
  previewId: string,
  audience: TeamPreviewAudience
): Promise<TeamPreview> =>
  callRuntimeRpc<TeamPreview>(
    target,
    'team.previews.setAudience',
    { projectId, previewId, audience },
    TIMEOUT
  )

export const stopTeamPreview = (
  target: RuntimeClientTarget,
  projectId: string,
  previewId: string
): Promise<unknown> =>
  callRuntimeRpc(target, 'team.previews.stop', { projectId, previewId }, TIMEOUT)

/** The preview's address with a sign-in for this person in it, which works once and for a minute. */
export async function readTeamPreviewUrl(
  target: RuntimeClientTarget,
  previewId: string,
  path: string
): Promise<string> {
  const { url } = await callRuntimeRpc<{ url: string }>(
    target,
    'team.previews.open',
    { previewId, startAt: path },
    TIMEOUT
  )
  // Script in an address would run as Orca's own.
  if (!/^https?:\/\//i.test(url)) {
    throw new Error(translate('web.teamPreview.failed', "Can't open this preview"))
  }
  return url
}

/** Shows a preview in a browser tab. Call it in the click itself: later a browser opens no tab. */
export async function openTeamPreview(
  target: RuntimeClientTarget,
  previewId: string | Promise<string>,
  path: string
): Promise<void> {
  const isWebClient = isWebClientLocation()
  const tab = isWebClient ? window.open('', '_blank') : null
  if (tab) {
    // The previewed app must not reach Orca's own tab.
    tab.opener = null
  }
  try {
    const url = await readTeamPreviewUrl(target, await previewId, path)
    if (tab) {
      tab.location.replace(url)
    } else if (isWebClient) {
      throw new Error(
        translate(
          'team.previews.tabBlocked',
          'Your browser blocked the new tab. Allow pop-ups for Orca, or copy the link.'
        )
      )
    } else {
      await openSystemHttpLink(url)
    }
  } catch (error) {
    tab?.close()
    throw error
  }
}
