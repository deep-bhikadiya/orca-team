// Orca Team: answers at the previews' own addresses. It checks who asks and passes the request, or the
// connection live reload uses, on to the running app.
import { request as askApp, type IncomingMessage, type ServerResponse } from 'node:http'
import type { Socket } from 'node:net'
import { pipeline, type Duplex } from 'node:stream'
import type { StoredPreview } from '../store/team-store-previews'
import type { PreviewAddress } from './preview-address'
import type { PreviewApps } from './preview-apps'
import type { PreviewGate, PreviewViewer } from './preview-gate'
import { headersForApp, headersForBrowser, isOwnPage } from './preview-headers'
import { sendPreviewPage, type PreviewPage } from './preview-page'
import { PREVIEW_ENTER_PATH, type TeamPreviews } from './team-previews'

/** On top of what Orca's own connections may use, so that a busy preview locks nobody out of Orca. */
export const PREVIEW_CONNECTIONS = 512
const MOST_PER_PREVIEW = 256

type Deps = {
  previews: Pick<TeamPreviews, 'load' | 'live' | 'maySee' | 'isSignedIn' | 'onChanged'>
  address: PreviewAddress
  /** Orca's web app, which gives signed-in people a ticket. */
  orcaUrl: string
  apps: Pick<PreviewApps, 'connect'>
  gate: PreviewGate
}

type Visit = { previewId: string; viewer: PreviewViewer | null; end: () => void }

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
    const id = this.deps.address.idOf(request.headers.host)
    if (id === null) {
      return false
    }
    this.serve(id, request, response).catch((error: unknown) => {
      console.warn('[team] could not show a preview:', error)
      sendPreviewPage(response, 'not-running')
    })
    return true
  }

  /** The same for a request to change to another protocol. Pages of a preview may not connect to Orca. */
  upgrade(request: IncomingMessage, socket: Duplex, head: Buffer): boolean {
    const id = this.deps.address.idOf(request.headers.host)
    if (id === null && !this.isFromPreview(request.headers.origin)) {
      return false
    }
    // Node takes its own listener off first, and an error nobody listens to stops the server.
    socket.on('error', () => socket.destroy())
    if (id === null) {
      refuse(socket, 403)
      return true
    }
    this.connect(id, request, socket, head).catch((error: unknown) => {
      console.warn('[team] could not connect to a preview:', error)
      socket.destroy()
    })
    return true
  }

  private async serve(
    id: string,
    request: IncomingMessage,
    response: ServerResponse
  ): Promise<void> {
    await this.deps.previews.load()
    const preview = this.deps.previews.live(id)
    const path = request.url ?? ''
    if (!preview || !path.startsWith('/')) {
      return sendPreviewPage(response, 'ended')
    }
    if (path.startsWith(`${PREVIEW_ENTER_PATH}?`)) {
      return this.enter(id, path, response)
    }
    const viewer = this.deps.gate.viewerOf(id, request.headers.cookie)
    const refused = this.refusal(preview, viewer, request)
    if (refused === 'sign-in' && request.method === 'GET' && isPageVisit(request)) {
      response.writeHead(302, {
        location: `${this.deps.orcaUrl}?${new URLSearchParams({ preview: id, path })}`,
        'cache-control': 'no-store'
      })
      response.end()
      return
    }
    if (refused) {
      return sendPreviewPage(response, refused)
    }
    const visit = this.visit(id, viewer, request.socket, () => response.destroy())
    if (!visit) {
      return sendPreviewPage(response, 'busy')
    }
    response.once('close', () => this.visits.delete(visit))
    const app = await this.deps.apps.connect(placeOf(preview))
    if (response.destroyed || !app) {
      app?.destroy()
      return sendPreviewPage(response, 'not-running')
    }
    this.pass(preview, app, request, response)
  }

  private pass(
    { id, port }: StoredPreview,
    app: Socket,
    request: IncomingMessage,
    response: ServerResponse
  ): void {
    const { address, gate } = this.deps
    const asked = askApp({
      createConnection: () => app,
      method: request.method,
      path: request.url,
      headers: headersForApp(request.headers, port, gate)
    })
    response.once('close', () => asked.destroy())
    asked.on('error', () => sendPreviewPage(response, 'not-running'))
    asked.on('response', (answered) => {
      response.writeHead(
        answered.statusCode ?? 502,
        headersForBrowser(answered.headers, port, address.urlOf(id), gate)
      )
      // Such as an event stream that says nothing yet.
      response.flushHeaders()
      pipeline(answered, response, () => {})
    })
    request.on('error', () => asked.destroy())
    request.pipe(asked)
  }

  private async connect(
    id: string,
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
    this.join(preview, app, request, socket, head)
  }

  private join(
    { id, port }: StoredPreview,
    app: Socket,
    request: IncomingMessage,
    socket: Duplex,
    head: Buffer
  ): void {
    const { address, gate } = this.deps
    const asked = askApp({
      createConnection: () => app,
      path: request.url,
      headers: {
        ...headersForApp(request.headers, port, gate),
        connection: 'Upgrade',
        upgrade: 'websocket'
      }
    })
    socket.once('close', () => app.destroy())
    asked.on('error', () => refuse(socket, 502))
    // Without the app's yes it stays an ordinary connection. A proxy would send the next visitor's request over
    // it, for any preview, and this app would get that.
    asked.on('response', ({ statusCode }) => {
      refuse(socket, statusCode ?? 502)
      asked.destroy()
    })
    asked.on('upgrade', (answered, _app, early) => {
      const headers = headersForBrowser(answered.headers, port, address.urlOf(id), gate)
      const lines = Object.entries(headers).flatMap(([name, value]) =>
        [value].flat().map((one) => `${name}: ${one}\r\n`)
      )
      app.once('close', () => socket.destroy())
      app.setNoDelay(true)
      socket.write(
        `HTTP/1.1 101 Switching Protocols\r\nconnection: Upgrade\r\nupgrade: websocket\r\n${lines.join('')}\r\n`,
        'latin1'
      )
      socket.write(early)
      app.write(head)
      app.pipe(socket)
      socket.pipe(app)
    })
    asked.end()
  }

  /** Changes a ticket for the cookie, then shows the page the visitor came for. */
  private enter(id: string, path: string, response: ServerResponse): void {
    const url = this.deps.address.urlOf(id)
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
  ): Extract<PreviewPage, 'elsewhere' | 'no-access' | 'sign-in'> | null {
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
    return viewer && this.deps.previews.isSignedIn(viewer) ? 'no-access' : 'sign-in'
  }

  private isFromPreview(origin: string | undefined): boolean {
    return !!origin && URL.canParse(origin) && this.deps.address.idOf(new URL(origin).host) !== null
  }

  /** Null when the preview, or all of them together, have as many visits open as they may. */
  private visit(
    previewId: string,
    viewer: PreviewViewer | null,
    socket: Socket,
    end: () => void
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
    for (const { previewId, viewer, end } of this.visits) {
      const preview = previews.live(previewId)
      if (!preview || !previews.maySee(preview, viewer)) {
        end()
      }
    }
  }
}

const placeOf = ({ projectId, port, createdBy }: StoredPreview) => ({
  projectId,
  port,
  userId: createdBy
})

/** Someone opens it as a page of its own, rather than a page asking for it. */
function isPageVisit({ headers }: IncomingMessage): boolean {
  return headers['sec-fetch-mode'] === undefined
    ? /\btext\/html\b/.test(headers.accept ?? '')
    : headers['sec-fetch-mode'] === 'navigate' && headers['sec-fetch-dest'] === 'document'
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

function refuse(socket: Duplex, status: number): void {
  if (socket.writableEnded) {
    return
  }
  socket.once('finish', () => socket.destroy())
  socket.end(`HTTP/1.1 ${status} Refused\r\nconnection: close\r\ncontent-length: 0\r\n\r\n`)
}
