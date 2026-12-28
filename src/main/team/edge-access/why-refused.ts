// Orca Team: removing a person ends their devices' pairing at once, so the refusal that follows can't say
// why. The desktop app then asks the server, as the browser does (`web/team/team-access-ended.ts`).
import { preferredEndpoint } from '../../../shared/remote-runtime/host-catalog/runtime-environments'
import { resolveEnvironment } from '../../../shared/remote-runtime/host-store/runtime-environment-store'
import { withTeamEdgeHeaders } from '../../../shared/team/edge-access-headers'
import { teamAccessEndedMessage } from '../../../shared/team/team-access'
import { mainSessionFetch } from '../../network/main-session-fetch'

const ANSWER_WAIT_MS = 5_000

/** What to tell someone whose account was removed. Null after any other refusal, and for other servers. */
export async function teamRemovalMessage(
  userDataPath: string,
  environmentId: string
): Promise<string | null> {
  try {
    const environment = await resolveEnvironment(userDataPath, environmentId)
    const { endpoint } = preferredEndpoint(environment)
    const url = new URL('/team/api/access', endpoint)
    if (!environment.pairedDeviceId || !['ws:', 'wss:'].includes(url.protocol)) {
      return null
    }
    url.protocol = url.protocol === 'wss:' ? 'https:' : 'http:'
    const response = await mainSessionFetch(url, {
      method: 'POST',
      headers: withTeamEdgeHeaders(endpoint, { headers: { 'content-type': 'application/json' } })
        .headers,
      body: JSON.stringify({ deviceId: environment.pairedDeviceId }),
      // The access token in the headers is for this host only.
      redirect: 'error',
      signal: AbortSignal.timeout(ANSWER_WAIT_MS)
    })
    const answer: unknown = await response.json()
    // Only a removal: Orca asks a suspended person's server again and again, which a lost pairing never needs.
    return typeof answer === 'object' && answer && 'access' in answer && answer.access === 'removed'
      ? teamAccessEndedMessage('removed')
      : null
  } catch {
    // Not a team server, an older one, or out of reach: the refusal stands as it is.
    return null
  }
}
