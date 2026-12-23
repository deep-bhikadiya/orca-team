// Orca Team: whether a call to GitHub may go on. A program can hold a call open for as long as it likes, so
// who it counts for is asked again whenever more of it has come.
import type { IncomingMessage, ServerResponse } from 'node:http'
import { Transform, type Readable } from 'node:stream'
import type { GitCaller } from './go-between'
import { readAll } from './go-between-headers'
import type { Refusal } from './go-between-rules'

const NOT_THE_SAME = 'Someone else wrote in this chat in the meantime. Run this again.'
const STALLED = 'This call to GitHub stopped halfway. Run it again.'
const LONGEST_BODY_MS = 5 * 60_000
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

/** A body that goes on as it comes, for as long as it keeps coming and its caller still counts. */
export function sentBody(
  request: IncomingMessage,
  response: ServerResponse,
  refusedNow: () => string | undefined,
  refuse: (sentence: string) => void
): Readable {
  let silence: NodeJS.Timeout | undefined
  const end = (sentence: string): void => {
    clearTimeout(silence)
    request.off('data', wait)
    request.unpipe()
    refuse(sentence)
  }
  const wait = (): void => {
    clearTimeout(silence)
    // Paused is GitHub taking its time, not the sender.
    silence = setTimeout(() => (request.isPaused() ? wait() : end(STALLED)), LONGEST_SILENCE_MS)
  }
  // Never goes on once refused, so GitHub doesn't get the end of it.
  const goOn = (next: () => void): void => {
    const refusal = refusedNow()
    if (refusal === undefined) {
      next()
    } else {
      end(refusal)
    }
  }
  const checked = new Transform({
    transform: (chunk, _encoding, done) => goOn(() => done(null, chunk)),
    flush: (done) => goOn(done)
  })
  wait()
  request.on('data', wait)
  request.once('end', () => clearTimeout(silence))
  response.once('close', () => clearTimeout(silence))
  return request.pipe(checked)
}
