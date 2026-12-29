// Orca Team: what somebody types or pastes as the address of their team server.
import { classifyRemotePairingHostname } from '../../remote-runtime/pairing/remote-pairing-address'

export type TeamServerAddress = {
  /** Where to look for the server, in order. A password goes only to the one that answered. */
  origins: readonly string[]
  /** Host and port, for people to read. */
  host: string
  /** The token of an invite link. */
  invite: string | null
}

export type TeamServerAddressProblem = 'empty' | 'invalid' | 'access-link'

export type ParsedTeamServerAddress =
  | ({ ok: true } & TeamServerAddress)
  | { ok: false; problem: TeamServerAddressProblem }

const SCHEME = /^([a-z][a-z\d+.-]*):\/\//i
/** Names that only a private network answers to. */
const PRIVATE_NAME = /\.(?:local|lan|internal|home\.arpa|ts\.net)$/

/** Whether nobody on the internet can listen in on a plain connection to this host. */
function isPrivateHost(hostname: string): boolean {
  return (
    classifyRemotePairingHostname(hostname) !== 'public' ||
    PRIVATE_NAME.test(hostname.toLowerCase().replace(/\.$/, ''))
  )
}

function originsFor(url: URL, scheme: string | undefined): string[] {
  const secure = `https://${url.host}`
  const plain = `http://${url.host}`
  if (!isPrivateHost(url.hostname) || scheme === 'https' || scheme === 'wss') {
    return [secure]
  }
  return scheme ? [plain] : [secure, plain]
}

export function parseTeamServerAddress(text: string): ParsedTeamServerAddress {
  const typed = text.trim()
  if (!typed) {
    return { ok: false, problem: 'empty' }
  }
  if (/^orca:/i.test(typed)) {
    return { ok: false, problem: 'access-link' }
  }
  const scheme = SCHEME.exec(typed)?.[1]?.toLowerCase()
  if (scheme && !['http', 'https', 'ws', 'wss'].includes(scheme)) {
    return { ok: false, problem: 'invalid' }
  }
  let url: URL
  try {
    // Always as http, so that every address is read by the same rules. The real scheme is chosen below.
    url = new URL(`http://${typed.replace(SCHEME, '')}`)
  } catch {
    return { ok: false, problem: 'invalid' }
  }
  // An email address would otherwise read as a user name and a host.
  if (!url.hostname || url.username || url.password) {
    return { ok: false, problem: 'invalid' }
  }
  const invite =
    url.pathname === '/team/join' ? new URLSearchParams(url.hash.slice(1)).get('invite') : null
  const origins = originsFor(url, scheme).map((origin) => new URL(origin))
  return {
    ok: true,
    origins: origins.map(({ origin }) => origin),
    host: origins[0].host,
    invite: invite || null
  }
}
