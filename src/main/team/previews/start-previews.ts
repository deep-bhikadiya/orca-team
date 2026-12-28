// Orca Team: puts previews of running apps on the server's web address.
import type { TeamAccounts } from '../accounts/team-accounts'
import type { TeamDirectory } from '../authz/team-directory'
import { setTeamPreviewSite } from '../http/team-http-registry'
import type { TeamRuntimeRpcServer } from '../team-runtime-rpc-server'
import type { TeamStoreRemote } from '../store/team-store-ops'
import { TEAM_PREVIEW_ADDRESS_ENV, previewAddress, webAddress } from './preview-address'
import { PreviewApps } from './preview-apps'
import { PreviewGate } from './preview-gate'
import { PreviewSite } from './preview-site'
import { TeamPreviews } from './team-previews'

export function startPreviews({
  store,
  directory,
  accounts,
  rpc,
  publicAddress,
  env
}: {
  store: TeamStoreRemote
  directory: TeamDirectory
  accounts: TeamAccounts
  rpc: Pick<TeamRuntimeRpcServer, 'teamProjectName' | 'pairedDevice' | 'onTeamProjectsChanged'>
  publicAddress: string | null
  env: NodeJS.ProcessEnv
}): TeamPreviews {
  const address = previewAddress(env[TEAM_PREVIEW_ADDRESS_ENV], publicAddress)
  const orca = publicAddress ? webAddress(publicAddress) : null
  const apps = new PreviewApps({ accounts })
  const gate = new PreviewGate(address?.secure ?? true)
  const previews = new TeamPreviews({
    store,
    directory,
    projectName: (projectId) => rpc.teamProjectName(projectId),
    isPaired: (deviceId) => rpc.pairedDevice(deviceId) !== undefined,
    address,
    apps,
    gate
  })
  rpc.onTeamProjectsChanged(() => previews.recheck())
  if (address && orca) {
    const orcaUrl = `${orca.origin}/web-index.html`
    setTeamPreviewSite(new PreviewSite({ previews, address, orcaUrl, apps, gate }))
  }
  return previews
}
