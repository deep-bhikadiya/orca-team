// Orca Team: small HTTP helpers for the team API that shares Orca's pairing listener.
import type { IncomingMessage, ServerResponse } from 'node:http'
import { isIP } from 'node:net'
import type { TrustedProxies } from './team-trusted-proxies'

const MAX_BODY_BYTES = 16 * 1024
const FORWARDING_HEADERS = [
  'cf-connecting-ip',
  'cf-ray',
  'x-forwarded-for',
  'forwarded',
  'x-real-ip'
]

export class TeamHttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string
  ) {
    super(message)
    this.name = 'TeamHttpError'
  }
}

export function sendTeamJson(response: ServerResponse, status: number, body: unknown): void {
  const text = JSON.stringify(body)
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'content-length': Buffer.byteLength(text)
  })
  response.end(text)
}

export function readTeamJsonBody(
  request: IncomingMessage,
  maxBytes = MAX_BODY_BYTES
): Promise<Record<string, unknown>> {
  const type = request.headers['content-type'] ?? ''
  if (!type.toLowerCase().startsWith('application/json')) {
    return Promise.reject(new TeamHttpError(415, 'invalid_request', 'Send JSON.'))
  }
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let size = 0
    request.on('data', (chunk: Buffer) => {
      size += chunk.length
      if (size > maxBytes) {
        reject(new TeamHttpError(413, 'invalid_request', 'Request too large.'))
        request.destroy()
        return
      }
      chunks.push(chunk)
    })
    request.on('error', reject)
    request.on('end', () => {
      try {
        const parsed: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'))
        if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
          throw new Error('not an object')
        }
        resolve(Object.fromEntries(Object.entries(parsed)))
      } catch {
        reject(new TeamHttpError(400, 'invalid_request', 'The request body is not a JSON object.'))
      }
    })
  })
}

export function requireString(body: Record<string, unknown>, key: string, maxLength = 320): string {
  const value = body[key]
  if (typeof value !== 'string' || !value.trim() || value.length > maxLength) {
    throw new TeamHttpError(400, 'invalid_request', `"${key}" is required.`)
  }
  return value
}

function isLoopbackAddress(address: string | undefined): boolean {
  return address === '127.0.0.1' || address === '::1' || address === '::ffff:127.0.0.1'
}

/** True only for a request made on the server itself, not one a local proxy (cloudflared) forwarded. */
export function isDirectLocalRequest(request: IncomingMessage): boolean {
  return (
    isLoopbackAddress(request.socket.remoteAddress) &&
    FORWARDING_HEADERS.every((header) => request.headers[header] === undefined)
  )
}

/** The client address for rate limiting: Cloudflare's view, believed only from a trusted proxy. */
export function teamClientAddress(
  request: IncomingMessage,
  isTrustedProxy: TrustedProxies
): string {
  const forwarded = request.headers['cf-connecting-ip']
  if (
    isTrustedProxy(request.socket.remoteAddress) &&
    typeof forwarded === 'string' &&
    isIP(forwarded) !== 0
  ) {
    return forwarded
  }
  return request.socket.remoteAddress ?? 'unknown'
}
