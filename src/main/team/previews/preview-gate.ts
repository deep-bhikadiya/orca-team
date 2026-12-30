// Orca Team: how a preview knows its viewer. Orca's own sign-in never leaves Orca's address, so Orca gives a
// signed-in person a ticket that works once, and the preview's address changes it for a cookie of its own.
import { createTeamToken, hashTeamToken } from '../auth/team-secrets'

const TICKET_MS = 60_000
const PASS_MS = 12 * 60 * 60_000
const MOST_KEPT = 10_000

/** A person, and the signed-in device they opened the preview from. */
export type PreviewViewer = {
  userId: string
  deviceId: string
  /** When the cookie that says so ends. A ticket for another address of the same preview doesn't give more time. */
  until?: number
}

type Kept = { previewId: string; viewer: PreviewViewer; path: string; endsAt: number }

export class PreviewGate {
  private readonly tickets = new Map<string, Kept>()
  private readonly passes = new Map<string, Kept>()
  private readonly cookieName: string

  constructor(
    private readonly secure: boolean,
    private readonly now: () => number = Date.now
  ) {
    // The prefix keeps apps on neighbouring names from setting it. Browsers take it over https only.
    this.cookieName = secure ? '__Host-orca-preview' : 'orca-preview'
  }

  ticket(previewId: string, viewer: PreviewViewer, path: string): string {
    return this.keep(this.tickets, { previewId, viewer, path, endsAt: this.now() + TICKET_MS })
  }

  /** The cookie for a ticket and the page it was for; null when it was used, is too old or is another's. */
  enter(previewId: string, ticket: string): { cookie: string; path: string } | null {
    const kept = this.take(this.tickets, previewId, ticket)
    this.tickets.delete(hashTeamToken(ticket))
    if (!kept) {
      return null
    }
    const endsAt = Math.min(kept.viewer.until ?? Infinity, this.now() + PASS_MS)
    const pass = this.keep(this.passes, { ...kept, endsAt })
    const secure = this.secure ? '; Secure' : ''
    // Not Strict: browsers leave that out when Orca's page leads here.
    return {
      cookie: `${this.cookieName}=${pass}; Path=/; HttpOnly; SameSite=Lax${secure}`,
      path: kept.path
    }
  }

  viewerOf(previewId: string, cookies: string | undefined): PreviewViewer | null {
    for (const [name, value] of splitCookies(cookies)) {
      const kept = name === this.cookieName && this.take(this.passes, previewId, value)
      if (kept) {
        return { ...kept.viewer, until: kept.endsAt }
      }
    }
    return null
  }

  /** The browser's cookies as the app may see them. */
  withoutPass(cookies: string | undefined): string | undefined {
    const left = splitCookies(cookies).filter(
      // Cloudflare Access puts a sign-in of its own in these.
      ([name]) => name !== this.cookieName && !name.startsWith('CF_')
    )
    return left.map(([name, value]) => `${name}=${value}`).join('; ') || undefined
  }

  isPass(setCookie: string): boolean {
    return setCookie.split('=')[0].trim() === this.cookieName
  }

  private keep(where: Map<string, Kept>, kept: Kept): string {
    const now = this.now()
    for (const [key, { endsAt }] of where) {
      if (endsAt > now && where.size < MOST_KEPT) {
        break
      }
      where.delete(key)
    }
    const token = createTeamToken()
    where.set(hashTeamToken(token), kept)
    return token
  }

  private take(where: Map<string, Kept>, previewId: string, token: string): Kept | null {
    const kept = where.get(hashTeamToken(token))
    return kept && kept.previewId === previewId && kept.endsAt > this.now() ? kept : null
  }
}

function splitCookies(cookies: string | undefined): [string, string][] {
  return (cookies ?? '').split(';').flatMap((part): [string, string][] => {
    const at = part.indexOf('=')
    return at > 0 ? [[part.slice(0, at).trim(), part.slice(at + 1).trim()]] : []
  })
}
