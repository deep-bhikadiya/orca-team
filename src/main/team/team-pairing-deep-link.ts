// Orca Team: "Open in Orca" on the server's sign-in page, orca://pair?code=<one-time code>. Any web page can
// send one, so this only decides whether a link may fill in the add-server form; the person still confirms there.
import { parseHostAccessLink } from '../../shared/remote-runtime/pairing/remote-pairing-address'

// A server's own link is well under 1,000 characters.
const MAX_LENGTH = 4096
const PAIRING_LINK = /^orca:\/\/pair\/?\?code=[A-Za-z0-9_-]+$/

/** The link itself, or null for anything but a complete link to an Orca server. Holds a secret: never log it. */
export function parseTeamPairingDeepLink(value: string): string | null {
  if (value.length > MAX_LENGTH || !PAIRING_LINK.test(value)) {
    return null
  }
  const parsed = parseHostAccessLink(value)
  // Only a "runtime" link connects to the address the form shows and to nothing else (no relay).
  return parsed.ok && parsed.value.pairing.scope === 'runtime' ? value : null
}
