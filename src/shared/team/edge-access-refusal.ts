// Orca Team: tells a Cloudflare Access refusal apart from a server that is down.
// No Node imports: the renderer reads the message too.

/** `missing`: Orca sent no token. `wrong`: it sent one and Cloudflare turned it down. */
export type EdgeAccessRefusal = 'missing' | 'wrong'

const REFUSAL_TEXT: Record<EdgeAccessRefusal, string> = {
  missing: 'Cloudflare Access protects this server, and Orca has no access token for it.',
  wrong: 'Cloudflare Access protects this server and did not accept the access token.'
}

/** The last refusal per endpoint: `ws` reports only the status code to the socket's error handler. */
const refusals = new Map<string, EdgeAccessRefusal>()

type RefusalHeaders = Record<string, string | string[] | undefined>

/** Without a valid token Access answers with its sign-in page, or refuses with its own headers. */
export function isEdgeAccessRefusal(status: number | undefined, headers: RefusalHeaders): boolean {
  if (status === 401 || status === 403) {
    return Object.keys(headers).some((name) => name.toLowerCase().startsWith('cf-access-'))
  }
  if (status !== 302 || typeof headers.location !== 'string') {
    return false
  }
  try {
    const { hostname, pathname } = new URL(headers.location)
    return (
      hostname.endsWith('.cloudflareaccess.com') || pathname.startsWith('/cdn-cgi/access/login')
    )
  } catch {
    return false
  }
}

export function noteEdgeAccessAnswer(endpoint: string, refusal: EdgeAccessRefusal | null): void {
  if (refusal) {
    refusals.set(endpoint, refusal)
  } else {
    refusals.delete(endpoint)
  }
}

/** The sentence to add to a failed connection, or null when Cloudflare did not refuse this one. */
export function edgeAccessRefusalText(error: unknown, endpoint: string): string | null {
  const refusal = refusals.get(endpoint)
  return refusal && error instanceof Error && error.message.startsWith('Unexpected server response')
    ? REFUSAL_TEXT[refusal]
    : null
}

/** Reads the refusal back from a connection error that crossed a process or the wire as text. */
export function edgeAccessRefusalIn(message: string | null | undefined): EdgeAccessRefusal | null {
  if (!message) {
    return null
  }
  return message.includes(REFUSAL_TEXT.missing)
    ? 'missing'
    : message.includes(REFUSAL_TEXT.wrong)
      ? 'wrong'
      : null
}
