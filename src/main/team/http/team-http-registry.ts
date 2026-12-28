// Orca Team: the team's place on Orca's pairing listener. Empty unless team mode started it.
import type { IncomingMessage, RequestListener, Server } from 'node:http'
import type { Socket } from 'node:net'
import type { Duplex } from 'node:stream'
import type { WebSocketServer } from 'ws'

type TeamHttpHandler = (...args: Parameters<RequestListener>) => boolean

/** Both answer false for what is Orca's own. */
type TeamPreviewSite = {
  /** How many connections it may need beside Orca's. */
  connections: number
  uncount: (socket: Socket) => void
  answer: TeamHttpHandler
  upgrade: (request: IncomingMessage, socket: Duplex, head: Buffer) => boolean
}

let handler: TeamHttpHandler | null = null
let previews: TeamPreviewSite | null = null

export function setTeamHttpHandler(next: TeamHttpHandler | null): void {
  handler = next
}

export function setTeamPreviewSite(next: TeamPreviewSite | null): void {
  previews = next
}

/** Lets the team API answer its own paths before Orca's static web client sees the request. */
export function withTeamHttpRoutes(fallback: RequestListener): RequestListener {
  return (request, response) => {
    // First, and by host alone: nothing of Orca's may show on a preview's address.
    if (previews?.answer(request, response) || handler?.(request, response)) {
      return
    }
    if (previews) {
      // A preview's page counts as the same site as Orca's where they share a domain.
      response.setHeader('x-frame-options', 'SAMEORIGIN')
    }
    fallback(request, response)
  }
}

/** The same for connections that change protocol, such as live reload. `wss` keeps all others. `limit` holds the
 *  few that somebody may have open without signing in, where those to previews don't count. */
export function takeTeamUpgrades(
  server: Server,
  wss: WebSocketServer,
  limit: { forget: (socket: Socket) => void; recount: (socket: Socket) => boolean }
): void {
  const site = previews
  if (!site) {
    return
  }
  const open = new Set<Duplex>()
  server.maxConnections += site.connections
  site.uncount = (socket) => limit.forget(socket)
  // The one that `wss` added. It would answer these too.
  server.removeAllListeners('upgrade')
  server.on('upgrade', (request, socket, head) => {
    if (site.upgrade(request, socket, head)) {
      open.add(socket)
      socket.once('close', () => open.delete(socket))
      return
    }
    if (!limit.recount(request.socket)) {
      socket.destroy()
      return
    }
    wss.handleUpgrade(request, socket, head, (ws) => wss.emit('connection', ws, request))
  })
  // The server no longer counts them as its own and would wait for them forever when it stops.
  wss.once('close', () => open.forEach((socket) => socket.destroy()))
}
