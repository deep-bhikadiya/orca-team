import http from 'node:http'
import https from 'node:https'
import { connect } from 'node:net'
import { vi } from 'vitest'

/** An address that needs a secure connection: Orca sends a token to no other kind. */
export const TEAM_ENDPOINT = 'wss://team.example.com/runtime'

export type EdgeAccessGate = {
  /** The token that each connection brought, in order; null when it brought none. */
  tokens: ({ clientId: string; clientSecret: string } | null)[]
  close: () => Promise<void>
}

/**
 * Cloudflare Access in front of the team server. Every secure connection of this process lands here, on a
 * local port, without TLS. Without a token it answers with its sign-in page, with one as a server that is down.
 */
export async function startEdgeAccessGate(): Promise<EdgeAccessGate> {
  const tokens: EdgeAccessGate['tokens'] = []
  const server = http.createServer().on('upgrade', ({ headers }, socket) => {
    const clientId = headers['cf-access-client-id']
    const clientSecret = headers['cf-access-client-secret']
    const brought = typeof clientId === 'string' && typeof clientSecret === 'string'
    tokens.push(brought ? { clientId, clientSecret } : null)
    socket.end(
      brought
        ? 'HTTP/1.1 502 Bad Gateway\r\n\r\n'
        : 'HTTP/1.1 302 Found\r\nlocation: https://team.cloudflareaccess.com/cdn-cgi/access/login\r\n\r\n'
    )
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  const port = typeof address === 'object' && address ? address.port : 0
  const secure = vi
    .spyOn(https, 'request')
    .mockImplementation((options: string | URL | https.RequestOptions) => {
      if (typeof options === 'string' || options instanceof URL) {
        throw new TypeError('This gate only takes the requests of WebSocket connections.')
      }
      return http.request({ ...options, createConnection: () => connect(port, '127.0.0.1') })
    })
  return {
    tokens,
    close: async () => {
      secure.mockRestore()
      await new Promise((resolve) => server.close(resolve))
    }
  }
}
