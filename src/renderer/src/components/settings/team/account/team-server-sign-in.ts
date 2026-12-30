// Orca Team: the way back in to a team server that no longer lets the desktop app in.
import type { PublicKnownRuntimeEnvironment } from '../../../../../../shared/remote-runtime/host-catalog/runtime-environments'
import type { TeamAccessEnded } from '../../../../../../shared/team/team-access'
import { wasTeamServer } from './team-access-notices'

/** Why a server that refuses this computer no longer lets the person in; null when it is no team server. */
export function teamRefusal(
  environmentId: string,
  given: TeamAccessEnded | undefined
): TeamAccessEnded | null {
  // A device the server no longer knows is refused without a reason.
  return given ?? (wasTeamServer(environmentId) ? 'signed-out' : null)
}

const WEB_SCHEMES = new Map([
  ['wss:', 'https:'],
  ['ws:', 'http:']
])

/** The address that a server was saved with. */
export function teamServerEndpoint({
  endpoints,
  preferredEndpointId
}: Pick<PublicKnownRuntimeEnvironment, 'endpoints' | 'preferredEndpointId'>): string | undefined {
  return (endpoints.find(({ id }) => id === preferredEndpointId) ?? endpoints[0])?.endpoint
}

/** The server's page that gives a code for the app, at the address it was saved with; null for one
 *  that no browser can open. */
export function teamSignInPage(
  environment: Pick<PublicKnownRuntimeEnvironment, 'endpoints' | 'preferredEndpointId'>
): string | null {
  const saved = teamServerEndpoint(environment)
  const address = saved && URL.canParse(saved) ? new URL(saved) : null
  const scheme = address && WEB_SCHEMES.get(address.protocol)
  return scheme ? `${scheme}//${address.host}/team/sign-in?for=app` : null
}
