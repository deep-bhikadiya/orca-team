// Orca Team: the web address of each preview. Every one has a host name of its own, so that the pages of a
// previewed app can't read what the browser keeps for Orca or for another preview.
import { randomBytes } from 'node:crypto'

/** Such as `https://*.previews.example.com`, where `*` stands for the preview. */
export const TEAM_PREVIEW_ADDRESS_ENV = 'ORCA_TEAM_PREVIEW_ADDRESS'

const ID_START = 'p-'
const LETTERS = 'abcdefghijklmnopqrstuvwxyz234567'
const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]'])

export type PreviewAddress = {
  /** Its links open only on the computer that the server runs on. */
  onlyHere: boolean
  secure: boolean
  urlOf: (id: string) => string
  /** The preview a Host header names, also one that is gone; null for every other host. */
  idOf: (host: string | undefined) => string | null
}

/** 100 random bits: an "Everyone" link is protected by nothing else. */
export function createPreviewId(): string {
  return ID_START + [...randomBytes(20)].map((byte) => LETTERS[byte % LETTERS.length]).join('')
}

/** Null when nobody chose an address and the server's own can't have names under it. Throws on a bad one. */
export function previewAddress(
  setting: string | undefined,
  publicAddress: string | null
): PreviewAddress | null {
  const own = publicAddress ? webAddress(publicAddress) : null
  const chosen = setting?.trim()
  if (chosen) {
    const address = fromPattern(chosen)
    if (!address || address.idOf(own?.host) !== null) {
      throw new Error(
        `${TEAM_PREVIEW_ADDRESS_ENV} must look like https://*.previews.example.com, not "${chosen}".`
      )
    }
    return address
  }
  return own && LOOPBACK.has(own.hostname)
    ? fromPattern(`${own.protocol}//*.localhost${own.port && `:${own.port}`}`)
    : null
}

/** The address people open Orca at, however the operator wrote it. */
export function webAddress(publicAddress: string): URL | null {
  const written = /^[a-z]+:\/\//i.test(publicAddress) ? publicAddress : `http://${publicAddress}`
  const url = URL.canParse(written.replace(/^ws/i, 'http'))
    ? new URL(written.replace(/^ws/i, 'http'))
    : null
  return url && /^https?:$/.test(url.protocol) ? url : null
}

function fromPattern(pattern: string): PreviewAddress | null {
  const parts = /^(https?):\/\/([a-z0-9-]*)\*([a-z0-9-]*(?:\.[a-z0-9-]+)+)(:\d+)?\/?$/i.exec(
    pattern
  )
  if (!parts || !URL.canParse(pattern.replace('*', 'x'))) {
    return null
  }
  const [protocol, before, after] = parts.slice(1, 4).map((part) => part.toLowerCase())
  const port = parts[4] ?? ''
  return {
    onlyHere: after === '.localhost',
    secure: protocol === 'https',
    urlOf: (id) => `${protocol}://${before}${id}${after}${port}`,
    idOf: (host) => {
      const name = host?.toLowerCase().replace(/:\d+$/, '') ?? ''
      const id = name.slice(before.length, -after.length)
      return name === before + id + after && id.startsWith(ID_START) && !id.includes('.')
        ? id
        : null
    }
  }
}
