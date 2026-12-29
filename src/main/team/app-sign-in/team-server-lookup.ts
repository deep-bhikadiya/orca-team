// Orca Team: finds out what is at an address before anyone's password is sent there.
import { z } from 'zod'
import { lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'
import type { TeamAppSignInFailure } from '../../../shared/team/app-sign-in/team-app-sign-in'
import {
  openTeamEdgeWebSocket,
  withTeamEdgeHeaders
} from '../../../shared/team/edge-access-headers'
import {
  edgeAccessRefusalIn,
  edgeAccessRefusalText
} from '../../../shared/team/edge-access-refusal'
import { mainSessionFetch } from '../../network/main-session-fetch'

const LOOKUP_WAIT_MS = 10_000
/** Checking a password is slow on purpose, and a small server is slower still. */
const ANSWER_WAIT_MS = 30_000

const Status = lazyZodSchema(() => z.object({ teamMode: z.literal(true), setUp: z.boolean() }))

export type TeamServerLookup = { origin: string } | TeamAppSignInFailure

export type TeamApiAnswer = { status: number; body: unknown }

/** One call to the team API. The headers and the body are for this server only, so no redirect is followed. */
async function teamApi(
  origin: string,
  path: string,
  init: { method: 'GET' | 'POST'; body?: string },
  waitMs: number
): Promise<TeamApiAnswer> {
  const response = await mainSessionFetch(`${origin}/team/api/${path}`, {
    ...init,
    headers: withTeamEdgeHeaders(origin, { headers: { 'content-type': 'application/json' } })
      .headers,
    redirect: 'error',
    signal: AbortSignal.timeout(waitMs)
  })
  const text = await response.text()
  let body: unknown = null
  try {
    body = JSON.parse(text)
  } catch {
    // Not the team API: a proxy's or another site's page.
  }
  return { status: response.status, body }
}

export function postToTeamServer(
  origin: string,
  path: string,
  body: Readonly<Record<string, unknown>>
): Promise<TeamApiAnswer> {
  return teamApi(origin, path, { method: 'POST', body: JSON.stringify(body) }, ANSWER_WAIT_MS)
}

/** What a failed call hides: a redirect to the sign-in page of Cloudflare Access, some other site, or nothing. */
function whatIsThere(origin: string): Promise<TeamAppSignInFailure> {
  const endpoint = origin.replace(/^http/, 'ws')
  return new Promise((resolve) => {
    const socket = openTeamEdgeWebSocket(endpoint, { handshakeTimeout: LOOKUP_WAIT_MS })
    socket.once('open', () => {
      socket.terminate()
      resolve({ problem: 'not-team-server', origin })
    })
    socket.once('error', (error) => {
      const refusal = edgeAccessRefusalIn(edgeAccessRefusalText(error, endpoint))
      if (refusal) {
        resolve({ problem: 'edge-access', endpoint, refusal })
        return
      }
      const status = Number(/^Unexpected server response: (\d+)/.exec(error.message)?.[1] ?? 0)
      // A proxy answers with 5xx for a server that is down.
      resolve({
        problem: status > 0 && status < 500 ? 'not-team-server' : 'unreachable',
        origin
      })
    })
  })
}

async function lookAt(origin: string): Promise<TeamServerLookup> {
  const answer = await teamApi(origin, 'status', { method: 'GET' }, LOOKUP_WAIT_MS).catch(
    () => null
  )
  const status = Status.safeParse(answer?.body)
  if (status.success) {
    return status.data.setUp ? { origin } : { problem: 'not-set-up', origin }
  }
  return whatIsThere(origin)
}

/** The first of the origins with a team server that people can sign in to, or the most telling failure. */
export async function findTeamServer(origins: readonly string[]): Promise<TeamServerLookup> {
  let failure: TeamAppSignInFailure = { problem: 'unreachable', origin: origins[0] ?? '' }
  for (const origin of origins) {
    const found = await lookAt(origin)
    if (!('problem' in found)) {
      return found
    }
    if (found.problem !== 'unreachable') {
      failure = found
    }
  }
  return failure
}
