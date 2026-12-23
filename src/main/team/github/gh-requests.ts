// Orca Team: sends gh's checked calls to GitHub.
import * as http from 'node:http'
import * as https from 'node:https'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Readable } from 'node:stream'

type Sent = {
  method: string
  headers: Record<string, string>
  /** A stream goes on as it comes. */
  body?: Buffer | Readable
  /** When this one closes, nobody waits for the answer any more. */
  until: ServerResponse
  /** Only for a change. GitHub makes it once it has all of it, so it is then waited for even if nobody else
   *  does, and `lost` is told when no answer comes. */
  change?: { lost: () => void }
}

/** How long GitHub may say nothing about a change that only the activity log waits for. */
const LOG_WAITS_MS = 60_000

export function askGithubFor(
  target: URL,
  { method, headers, body, until, change }: Sent
): Promise<IncomingMessage> {
  const { request: open } = target.protocol === 'http:' ? http : https
  return new Promise((resolve, reject) => {
    const github = open(target, { method, headers, agent: false }, resolve)
    github.on('error', (error) => {
      if (github.writableFinished) {
        change?.lost()
      }
      reject(error)
    })
    const leave = (): void => {
      if (change && (!body || Buffer.isBuffer(body) || body.readableEnded)) {
        github.setTimeout(LOG_WAITS_MS, () => github.destroy())
      } else {
        github.destroy()
      }
    }
    until.on('close', leave)
    if (until.destroyed) {
      leave()
    }
    if (body && !Buffer.isBuffer(body)) {
      body.pipe(github)
    } else {
      github.end(body)
    }
  })
}

const MOVED = new Set([301, 302, 303, 307, 308])
const MAX_MOVES = 5

/** Logs, archives and release files are kept on other servers, and gh would ask for those here too. The
 *  address GitHub gives is a pass of its own, so no token goes there. */
export async function fromStorage(
  answered: IncomingMessage,
  from: URL,
  until: ServerResponse
): Promise<IncomingMessage> {
  let at = from
  let answer = answered
  for (let moves = 0; moves < MAX_MOVES; moves += 1) {
    const { location } = answer.headers
    const next = MOVED.has(answer.statusCode ?? 0) && location ? new URL(location, at) : undefined
    // Another address of GitHub's own: gh asks for it here, and it is checked like any other.
    if (!next || next.origin === from.origin || next.protocol !== from.protocol) {
      return answer
    }
    answer.resume()
    at = next
    answer = await askGithubFor(next, { method: 'GET', headers: {}, until })
  }
  return answer
}
