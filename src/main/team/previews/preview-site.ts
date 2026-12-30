// Orca Team: answers at the previews' own addresses. It checks who asks and passes the request, or the
// connection live reload uses, on to the running app.
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Socket } from 'node:net'
import type { Duplex } from 'node:stream'
import type { StoredPreview } from '../store/team-store-previews'
import type { PreviewAddress } from './preview-address'
import { placeOf, type PreviewApps } from './preview-apps'
import type { PreviewGate, PreviewViewer } from './preview-gate'
import { isOwnPage } from './preview-headers'
import { sendPreviewPage, type PreviewPage } from './preview-page'
import { joinSockets, passRequest, refuse } from './preview-relay'
import { PREVIEW_ENTER_PATH, type TeamPreviews } from './team-previews'

/** On top of what Orca's own connections may use, so that a busy preview locks nobody out of Orca. */
export const PREVIEW_CONNECTIONS = 512
const MOST_PER_PREVIEW = 256

type Deps = {
  previews: Pick<
    TeamPreviews,
    'load' | 'live' | 'linkTo' | 'open' | 'maySee' | 'isSignedIn' | 'isStarting' | 'onChanged'
  >
  address: PreviewAddress
  /** Orca's web app, which gives signed-in people a ticket. */
  orcaUrl: string
  apps: Pick<PreviewApps, 'connect'>
  gate: PreviewGate
}

type Refusal = Extract<PreviewPage, 'elsewhere' | 'no-access' | 'sign-in'>
type Asked = NonNullable<ReturnType<PreviewAddress['askedAt']>>
type Visit = {
  previewId: string
  viewer: PreviewViewer | null
  /** Shows this page if the visitor has nothing of the app yet. */
  end: (page: PreviewPage) => void
}

export class PreviewSite {
  readonly connections = PREVIEW_CONNECTIONS
  /** Tells the listener that a connection counts here now, no longer among those that didn't sign in to Orca. */
  uncount: (socket: Socket) => void = () => {}
  private readonly visits = new Set<Visit>()
  private readonly taken = new Set<Socket>()

  constructor(private readonly deps: Deps) {
    deps.previews.onChanged(() => this.endLostVisits())
  }

  /** False for a request to Orca itself. */
  answer(request: IncomingMessage, response: ServerResponse): boolean {
    const asked = this.deps.address.askedAt(request.headers.host)
    if (asked === null) {
      return false
    }
    this.serve(asked, request, response).catch((error: unknown) => {
      console.warn('[team] could not show a preview:', error)
      sendPreviewPage(response, 'not-running')
    })
    return true
  }

  /** The same for a request to change to another protocol. Pages of a preview may not connect to Orca. */
  upgrade(request: IncomingMessage, socket: Duplex, head: Buffer): boolean {
    const asked = this.deps.address.askedAt(request.headers.host)
    if (asked === null && !this.isFromPreview(request.headers.origin)) {
      return false
    }
    // Node takes its own listener off first, and an error nobody listens to stops the server.
    socket.on('error', () => socket.destroy())
    if (asked === null) {
      refuse(socket, 403)
      return true
    }
    this.connect(asked, request, socket, head).catch((error: unknown) => {
      console.warn('[team] could not connect to a preview:', error)
      socket.destroy()
    })
    return true
  }

  private async serve(
    { id, url }: Asked,
    request: IncomingMessage,
    response: ServerResponse
  ): Promise<void> {
    await this.deps.previews.load()
    const preview = this.deps.previews.live(id)
    const path = request.url ?? ''
    if (!preview || !path.startsWith('/')) {
      return sendPreviewPage(response, this.deps.previews.isStarting ? 'not-running' : 'ended')
    }
    if (path.startsWith(`${PREVIEW_ENTER_PATH}?`)) {
      return this.enter({ id, url }, path, response)
    }
    const viewer = this.deps.gate.viewerOf(id, request.headers.cookie)
    const refused = this.refusal(preview, viewer, request)
    const isPage = request.method === 'GET' && isPageVisit(request)
    if (refused === 'sign-in' && isPage) {
      return leadTo(response, `${this.deps.orcaUrl}?${new URLSearchParams({ preview: id, path })}`)
    }
    if (refused) {
      return sendPreviewPage(response, refused)
    }
    // One from before a name changed, or from someone else's app on this port: its names may be wrong by now.
    if (isPage && url !== this.deps.previews.linkTo(preview)) {
      return leadTo(response, await this.deps.previews.open(viewer, id, path))
    }
    const visit = this.visit(id, viewer, request.socket, (page) => sendPreviewPage(response, page))
    if (!visit) {
      return sendPreviewPage(response, 'busy')
    }
    response.once('close', () => this.visits.delete(visit))
    const app = await this.deps.apps.connect(placeOf(preview))
    // The visitor left, or lost access.
    if (response.destroyed || response.writableEnded) {
      app?.destroy()
      return
    }
    if (!app) {
      return sendPreviewPage(response, 'not-running')
    }
    passRequest(app, { port: preview.port, url, gate: this.deps.gate }, request, response)
  }

  private async connect(
    { id, url }: Asked,
    request: IncomingMessage,
    socket: Duplex,
    head: Buffer
  ): Promise<void> {
    await this.deps.previews.load()
    const preview = this.deps.previews.live(id)
    const viewer = this.deps.gate.viewerOf(id, request.headers.cookie)
    const isLiveReload =
      request.headers.upgrade?.toLowerCase() === 'websocket' && request.url?.startsWith('/')
    if (!preview || !isLiveReload) {
      return refuse(socket, preview ? 400 : 404)
    }
    if (this.refusal(preview, viewer, request)) {
      return refuse(socket, 403)
    }
    const visit = this.visit(id, viewer, request.socket, () => socket.destroy())
    if (!visit) {
      return refuse(socket, 503)
    }
    socket.once('close', () => this.visits.delete(visit))
    const app = await this.deps.apps.connect(placeOf(preview))
    if (socket.destroyed || !app) {
      app?.destroy()
      return refuse(socket, 502)
    }
    const site = { port: preview.port, url, gate: this.deps.gate }
    joinSockets(app, site, request, request.socket, head)
  }

  /** Changes a ticket for the cookie, then shows the page the visitor came for. */
  private enter({ id, url }: Asked, path: string, response: ServerResponse): void {
    const ticket = new URL(path, url).searchParams.get('ticket') ?? ''
    const entered = this.deps.gate.enter(id, ticket)
    response.writeHead(303, {
      // A used ticket leads to the preview too: whoever has the cookie sees it, others get a new ticket.
      location: url + (entered?.path ?? '/'),
      'cache-control': 'no-store',
      'referrer-policy': 'no-referrer',
      ...(entered && { 'set-cookie': entered.cookie })
    })
    response.end()
  }

  /** Why this visitor doesn't get the app, or null. */
  private refusal(
    preview: StoredPreview,
    viewer: PreviewViewer | null,
    request: IncomingMessage
  ): Refusal | null {
    if (preview.audience === 'everyone') {
      return null
    }
    // A teammate's browser sends the cookie along when another project's preview asks for this one.
    if (!isAskedByItself(request)) {
      return 'elsewhere'
    }
    if (this.deps.previews.maySee(preview, viewer)) {
      return null
    }
    return this.withoutAccess(viewer)
  }

  private withoutAccess(viewer: PreviewViewer | null): Refusal {
    return viewer && this.deps.previews.isSignedIn(viewer) ? 'no-access' : 'sign-in'
  }

  private isFromPreview(origin: string | undefined): boolean {
    return (
      !!origin && URL.canParse(origin) && this.deps.address.askedAt(new URL(origin).host) !== null
    )
  }

  /** Null when the preview, or all of them together, have as many visits open as they may. */
  private visit(
    previewId: string,
    viewer: PreviewViewer | null,
    socket: Socket,
    end: Visit['end']
  ): Visit | null {
    const open = [...this.visits].filter((visit) => visit.previewId === previewId).length
    if (open >= MOST_PER_PREVIEW || this.visits.size >= PREVIEW_CONNECTIONS) {
      return null
    }
    const visit = { previewId, viewer, end }
    this.visits.add(visit)
    if (!this.taken.has(socket) && this.taken.size < PREVIEW_CONNECTIONS) {
      this.taken.add(socket)
      socket.once('close', () => this.taken.delete(socket))
      this.uncount(socket)
    }
    return visit
  }

  /** Live reload and long answers stay open, so they end here when the visitor may no longer see them. */
  private endLostVisits(): void {
    const { previews } = this.deps
    for (const visit of this.visits) {
      const preview = previews.live(visit.previewId)
      if (!preview || !previews.maySee(preview, visit.viewer)) {
        this.visits.delete(visit)
        visit.end(preview ? this.withoutAccess(visit.viewer) : 'ended')
      }
    }
  }
}

function leadTo(response: ServerResponse, location: string): void {
  response.writeHead(302, { location, 'cache-control': 'no-store' })
  response.end()
}

/** Someone opens it as a page of its own, rather than a page asking for it. */
function isPageVisit({ headers }: IncomingMessage): boolean {
  return headers['sec-fetch-mode'] === undefined
    ? /\btext\/html\b/.test(headers.accept ?? '')
    : headers['sec-fetch-mode'] === 'navigate' &&
        // Empty when the app's own service worker asks for the page on the visitor's behalf.
        ['document', 'empty'].includes(String(headers['sec-fetch-dest']))
}

function isAskedByItself(request: IncomingMessage): boolean {
  const { origin, host, 'sec-fetch-site': site } = request.headers
  if (request.headers.upgrade !== undefined) {
    return isOwnPage(origin, host)
  }
  if (site === undefined) {
    return origin === undefined || isOwnPage(origin, host)
  }
  return (
    site === 'same-origin' || site === 'none' || (request.method === 'GET' && isPageVisit(request))
  )
}
