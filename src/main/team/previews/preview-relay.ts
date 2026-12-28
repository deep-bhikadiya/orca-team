// Orca Team: carries a visitor's request, or live reload's connection, to a previewed app and the answer back.
// The app is somebody's unfinished work: nothing it answers, or fails to, may harm the server.
import { request as askApp, type IncomingMessage, type ServerResponse } from 'node:http'
import type { Socket } from 'node:net'
import { pipeline, type Duplex } from 'node:stream'
import type { PreviewGate } from './preview-gate'
import { headersForApp, headersForBrowser } from './preview-headers'
import { sendPreviewPage } from './preview-page'

/** How long an app may take to agree to live reload, as some never answer a connection they don't know, and a
 *  visitor to take in the end of one. */
const WAIT_MS = 30_000
/** How long an app may take to say goodbye to a visitor who left. */
const LEAVE_MS = 1_000

export type RelayedApp = { port: number; url: string; gate: PreviewGate }

export function passRequest(
  app: Socket,
  { port, url, gate }: RelayedApp,
  request: IncomingMessage,
  response: ServerResponse
): void {
  const asked = askApp({
    createConnection: () => app,
    method: request.method,
    path: request.url,
    // As a browser asks. An app told to close would drop its answer to an upload that it doesn't read to the end.
    headers: { ...headersForApp(request.headers, port, gate), connection: 'keep-alive' }
  })
  response.once('close', () => {
    // An app may answer before it has read all of an upload. What is left would block the visitor's connection
    // for the next request, which a proxy may send over it for somebody else.
    request.unpipe(asked)
    request.resume()
    app.destroy()
  })
  const giveUp = (): void => {
    sendPreviewPage(response, 'not-running')
    app.destroy()
  }
  asked.on('error', giveUp)
  // Nobody asked for another protocol here.
  asked.on('upgrade', giveUp)
  asked.on('response', (answered) => {
    if (response.writableEnded) {
      return
    }
    const status = answered.statusCode ?? 0
    try {
      // Node throws for a status or header that no browser would take, and that would stop the server.
      if (status < 200) {
        throw new Error(`status ${status}`)
      }
      response.writeHead(status, headersForBrowser(answered.headers, port, url, gate))
    } catch (error) {
      console.warn('[team] a previewed app gave an answer that is no HTTP:', error)
      return giveUp()
    }
    // Such as an event stream that says nothing yet.
    response.flushHeaders()
    pipeline(answered, response, () => {})
  })
  request.on('error', () => app.destroy())
  request.pipe(asked)
}

/** For live reload. */
export function joinSockets(
  app: Socket,
  { port, url, gate }: RelayedApp,
  request: IncomingMessage,
  socket: Socket,
  head: Buffer
): void {
  const asked = askApp({
    createConnection: () => app,
    path: request.url,
    headers: {
      ...headersForApp(request.headers, port, gate),
      connection: 'Upgrade',
      upgrade: 'websocket'
    }
  })
  const late = setTimeout(() => {
    refuse(socket, 504)
    app.destroy()
  }, WAIT_MS)
  socket.once('close', () => {
    clearTimeout(late)
    app.destroy()
  })
  // The listener leaves a connection half open when only the visitor's side has ended.
  socket.once('end', () => setTimeout(() => socket.destroy(), LEAVE_MS))
  asked.on('error', () => refuse(socket, 502))
  // Without the app's yes it stays an ordinary connection. A proxy would send the next visitor's request over
  // it, for any preview, and this app would get that.
  asked.on('response', ({ statusCode = 0 }) => {
    refuse(socket, statusCode < 200 ? 502 : statusCode)
    app.destroy()
  })
  asked.on('upgrade', (answered, _app, early) => {
    const headers = headersForBrowser(answered.headers, port, url, gate)
    const lines = Object.entries(headers).flatMap(([name, value]) =>
      [value].flat().map((one) => `${name}: ${one}\r\n`)
    )
    clearTimeout(late)
    // What the app said last may still be on its way to a slow visitor.
    app.once('close', () => {
      socket.destroySoon()
      setTimeout(() => socket.destroy(), WAIT_MS).unref()
    })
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

export function refuse(socket: Duplex, status: number): void {
  if (socket.writableEnded) {
    return
  }
  socket.once('finish', () => socket.destroy())
  socket.end(`HTTP/1.1 ${status} Refused\r\nconnection: close\r\ncontent-length: 0\r\n\r\n`)
}
