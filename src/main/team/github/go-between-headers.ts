// Orca Team: which headers go through the go-between. Never a sign-in, in either direction.
import type { IncomingMessage } from 'node:http'

const KEPT_BACK = new Set([
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'set-cookie',
  'strict-transport-security',
  'transfer-encoding',
  'www-authenticate'
])

export function passedOn(
  request: IncomingMessage,
  names: readonly string[]
): Record<string, string> {
  return Object.fromEntries(
    names.flatMap((name) => {
      const value = request.headers[name]
      return typeof value === 'string' ? [[name, value]] : []
    })
  )
}

export function returned(answered: IncomingMessage): Record<string, string | string[]> {
  return Object.fromEntries(
    Object.entries(answered.headers).flatMap(([name, value]) =>
      value === undefined || KEPT_BACK.has(name) ? [] : [[name, value]]
    )
  )
}

/** A whole body. Throws for one over `limit` bytes. */
export async function readAll(message: IncomingMessage, limit: number): Promise<Buffer> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of message) {
    size += chunk.length
    if (size > limit) {
      throw new Error('a body was too long')
    }
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}
