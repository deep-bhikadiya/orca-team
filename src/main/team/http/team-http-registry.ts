// Orca Team: the team API's place on Orca's pairing listener. Empty unless team mode started it.
import type { RequestListener } from 'node:http'

type TeamHttpHandler = (...args: Parameters<RequestListener>) => boolean

let handler: TeamHttpHandler | null = null

export function setTeamHttpHandler(next: TeamHttpHandler | null): void {
  handler = next
}

/** Lets the team API answer its own paths before Orca's static web client sees the request. */
export function withTeamHttpRoutes(fallback: RequestListener): RequestListener {
  return (request, response) => {
    if (handler?.(request, response)) {
      return
    }
    fallback(request, response)
  }
}
