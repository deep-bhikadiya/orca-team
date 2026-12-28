// Orca Team: what changes in the headers between a browser and a previewed app. The app is asked as if
// somebody opened it on the server itself, because development servers refuse other host names.
import type { IncomingHttpHeaders, OutgoingHttpHeaders } from 'node:http'
import type { PreviewGate } from './preview-gate'

const HOP_BY_HOP = new Set([
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'proxy-connection',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade'
])
/** Who the visitor is and which way they came: not the app's business, and easy to make up. */
const FROM_PROXIES = /^(cf-|cdn-|x-forwarded-|x-real-ip$|forwarded$|true-client-ip$)/
/** For the proxy in front of Orca: to keep an answer for others, or to send a file of its own. */
const TO_PROXIES =
  /cdn-cache-control$|^(surrogate-control|edge-control|x-sendfile|x-accel-(?!buffering$).*)$/
const LOCAL_NAMES = new Set(['localhost', '127.0.0.1', '0.0.0.0', '[::1]', '[::]'])

/** Whether a page of the preview itself sent this, going by an Origin or Referer header. */
export function isOwnPage(from: string | undefined, host: string | undefined): boolean {
  return !!from && URL.canParse(from) && new URL(from).host === host?.toLowerCase()
}

export function headersForApp(
  sent: IncomingHttpHeaders,
  port: number,
  gate: Pick<PreviewGate, 'withoutPass'>
): OutgoingHttpHeaders {
  const named = namedIn(sent.connection)
  const kept: OutgoingHttpHeaders = {}
  for (const [name, value] of Object.entries(sent)) {
    if (!HOP_BY_HOP.has(name) && !named.has(name) && !FROM_PROXIES.test(name)) {
      kept[name] = value
    }
  }
  // Orca's server has answered it already.
  delete kept.expect
  const app = `http://localhost:${port}`
  // Someone else's page keeps its own name here, so the app can still refuse it.
  if (isOwnPage(sent.origin, sent.host)) {
    kept.origin = app
  }
  if (sent.referer && isOwnPage(sent.referer, sent.host)) {
    kept.referer = app + sent.referer.slice(new URL(sent.referer).origin.length)
  }
  const cookie = gate.withoutPass(sent.cookie)
  delete kept.cookie
  return {
    ...kept,
    ...(cookie && { cookie }),
    // Node adds it by itself only for methods that usually have a body.
    ...(sent['transfer-encoding'] && { 'transfer-encoding': 'chunked' }),
    host: `localhost:${port}`
  }
}

export function headersForBrowser(
  answered: IncomingHttpHeaders,
  port: number,
  url: string,
  gate: Pick<PreviewGate, 'isPass'>
): OutgoingHttpHeaders {
  const named = namedIn(answered.connection)
  const kept: OutgoingHttpHeaders = {}
  for (const [name, value] of Object.entries(answered)) {
    if (!HOP_BY_HOP.has(name) && !named.has(name) && !TO_PROXIES.test(name)) {
      kept[name] = value
    }
  }
  // Both would hold for the whole domain, so for other previews too.
  delete kept['strict-transport-security']
  delete kept['clear-site-data']
  if (answered.location) {
    kept.location = locationFor(answered.location, port, url)
  }
  if (answered['set-cookie']) {
    kept['set-cookie'] = answered['set-cookie']
      .filter((cookie) => !gate.isPass(cookie))
      .map((cookie) => cookie.replace(/;\s*domain=[^;]*/gi, ''))
  }
  return {
    ...kept,
    // Whoever may see it can change at any time, so no cache in between may keep a copy.
    'cache-control': privateCaching(answered['cache-control']),
    'cdn-cache-control': 'no-store',
    'x-robots-tag': 'noindex'
  }
}

function namedIn(connection: string | undefined): Set<string> {
  return new Set((connection ?? '').split(',').map((name) => name.trim().toLowerCase()))
}

/** An app that leads to its own address on the server means this preview. */
function locationFor(location: string, port: number, url: string): string {
  const target = /^https?:\/\//i.test(location) && URL.canParse(location) ? new URL(location) : null
  return target && LOCAL_NAMES.has(target.hostname) && Number(target.port || 80) === port
    ? url + target.pathname + target.search + target.hash
    : location
}

function privateCaching(sent: string | undefined): string {
  const kept = (sent ?? '')
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part && !/^(public|private|s-maxage=.*|proxy-revalidate)$/i.test(part))
  return ['private', ...kept].join(', ')
}
