// Orca Team: the web address of each preview. Every port of a project has a host name of its own, so that the pages
// of a previewed app can't read what the browser keeps for Orca, for another project or for another port.
import { randomBytes } from 'node:crypto'
import { TEAM_PREVIEW_NAME } from '#shared/team/team-previews'
import { foldLatinAccents } from '#shared/text/latin-accent-folding'

/** Such as `https://*.example.net`, where `*` stands for the preview. */
export const TEAM_PREVIEW_ADDRESS_ENV = 'ORCA_TEAM_PREVIEW_ADDRESS'

const ID_START = 'preview-'
const LETTERS = 'abcdefghijklmnopqrstuvwxyz234567'
const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]'])
/** What a web address takes between two dots. */
const MOST_IN_NAME = 63
const MOST_FOR_PERSON = 16

/** What people read in a link, so that they see whose it is. */
export type LinkNames = { project: string; person: string | null }

export type PreviewAddress = {
  /** Its links open only on the computer that the server runs on. */
  onlyHere: boolean
  secure: boolean
  urlOf: (id: string, names: LinkNames) => string
  /** Which preview a Host header asks for, whether there is such a preview or not, and the address it was asked at.
   *  Null for Orca's own address and for names of another kind, where Orca itself answers. */
  askedAt: (host: string | undefined) => { id: string; url: string } | null
}

/** 50 random bits, which nobody finds by trying: an "Everyone" link is protected by nothing else. */
export function createPreviewCode(): string {
  return [...randomBytes(10)].map((byte) => LETTERS[byte % LETTERS.length]).join('')
}

/** The port goes in the name: proxies such as Cloudflare pass on only a few ports. */
export const previewIdOf = (code: string, port: number): string => `${ID_START}${code}-${port}`

/** Projects and people get other names, and links that were sent before still have to lead to the preview. */
function idIn(name: string): string {
  const fixed = TEAM_PREVIEW_NAME.exec(name)?.[1]
  return fixed ? ID_START + fixed : name
}

/** Web addresses have only these letters, so nothing is left of a name in another script. */
const readable = (name: string, most: number): string =>
  foldLatinAccents(name)
    .toLowerCase()
    .replace(/['\u2019]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-/, '')
    .slice(0, most)
    .replace(/-$/, '')

function nameOf(id: string, names: LinkNames, most: number): string {
  const fixed = TEAM_PREVIEW_NAME.exec(id)?.[1]
  // The first name is enough to know a teammate. Some people's name here is their email address.
  const person = readable(/[^\s@]+/.exec(names.person ?? '')?.[0] ?? '', MOST_FOR_PERSON)
  const end = [person, fixed].filter(Boolean).join('-')
  const left = most - end.length - 1
  return fixed && left >= ID_START.length
    ? `${readable(names.project, left) || 'preview'}-${end}`
    : id
}

/** Null when nobody chose an address and the server's own can't have names under it. Throws on a bad one. */
export function previewAddress(
  setting: string | undefined,
  publicAddress: string | null
): PreviewAddress | null {
  const own = publicAddress ? webAddress(publicAddress) : null
  const chosen = setting?.trim()
  if (chosen) {
    const address = fromPattern(chosen, own?.hostname)
    if (!address) {
      throw new Error(
        `${TEAM_PREVIEW_ADDRESS_ENV} must look like https://*.example.net, not "${chosen}".`
      )
    }
    return own && address
  }
  return own && LOOPBACK.has(own.hostname)
    ? fromPattern(`${own.protocol}//*.localhost${own.port && `:${own.port}`}`, own.hostname)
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

function fromPattern(pattern: string, own: string | undefined): PreviewAddress | null {
  const parts = /^(https?):\/\/([a-z0-9-]*)\*([a-z0-9-]*(?:\.[a-z0-9-]+)+)(:\d+)?\/?$/i.exec(
    pattern
  )
  if (!parts || !URL.canParse(pattern.replace('*', 'x'))) {
    return null
  }
  const [protocol, before, after] = parts.slice(1, 4).map((part) => part.toLowerCase())
  const port = parts[4] ?? ''
  const urlAt = (name: string): string => `${protocol}://${before}${name}${after}${port}`
  const most = MOST_IN_NAME - before.length - after.indexOf('.')
  return {
    onlyHere: after === '.localhost',
    secure: protocol === 'https',
    urlOf: (id, names) => urlAt(nameOf(id, names, most)),
    askedAt: (host) => {
      const asked = host?.toLowerCase().replace(/\.?(:\d+)?$/, '') ?? ''
      const isPreviews =
        asked !== own &&
        asked.length >= before.length + after.length &&
        asked.startsWith(before) &&
        asked.endsWith(after)
      const name = asked.slice(before.length, -after.length)
      return isPreviews ? { id: idIn(name), url: urlAt(name) } : null
    }
  }
}
