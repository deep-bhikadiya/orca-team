// Orca Team: whether a call to GitHub may go on. A program can hold a call open for as long as it likes, so
// who it counts for is asked again whenever more of it has come.
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { GitCaller } from './go-between'
import { readAll } from './go-between-headers'
import type { Refusal } from './go-between-rules'

const NOT_THE_SAME = 'Someone else wrote in this chat in the meantime. Run this again.'
const STALLED = 'This call to GitHub stopped halfway. Run it again.'
const LONGEST_BODY_MS = 5 * 60_000
const CHECK_MS = 5000
/** Git and gh send without such breaks once they have started. */
const LONGEST_SILENCE_MS = 2 * 60_000

export function admit(
  caller: GitCaller | undefined,
  account: number | undefined,
  notYours: string
): { caller: GitCaller } | Refusal {
  // Every call of a project comes from its one account, so an id of another project's is refused.
  if (!caller || account === undefined || caller.account !== account) {
    return { refuse: notYours }
  }
  return caller.refuse === undefined ? { caller } : { refuse: caller.refuse }
}

/** Why a call that was admitted for `before` may not go on as theirs. */
export function refusedSince(
  before: GitCaller,
  now: { caller: GitCaller } | Refusal
): string | undefined {
  if ('refuse' in now) {
    return now.refuse
  }
  const { person, project } = now.caller
  return person?.id === before.person?.id && project === before.project ? undefined : NOT_THE_SAME
}

/** All of a body that is checked before any of it goes on. */
export async function readSentBody(request: IncomingMessage, limit: number): Promise<Buffer> {
  const late = setTimeout(() => request.destroy(), LONGEST_BODY_MS)
  try {
    return await readAll(request, limit)
  } finally {
    clearTimeout(late)
  }
}

/** Ends a call whose body goes on as it comes, when the body stops coming or its caller no longer counts.
 *  Call it right after `pipe`: listening for the body starts it. */
export function watchSentBody(
  request: IncomingMessage,
  response: ServerResponse,
  refusedNow: () => string | undefined,
  refuse: (sentence: string) => void
): void {
  let silence = 0
  const checks = setInterval(() => {
    // Paused is GitHub taking its time, not the sender.
    silence = request.isPaused() ? 0 : silence + CHECK_MS
    const refusal = refusedNow() ?? (silence > LONGEST_SILENCE_MS ? STALLED : undefined)
    if (refusal !== undefined) {
      stop()
      request.unpipe()
      refuse(refusal)
    }
  }, CHECK_MS)
  const stop = (): void => clearInterval(checks)
  request.on('data', () => {
    silence = 0
  })
  request.once('end', stop)
  response.once('close', stop)
}
