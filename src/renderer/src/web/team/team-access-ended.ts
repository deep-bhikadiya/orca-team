// Orca Team: notices that this browser can't use its team server any more, and why. Nothing here runs
// on a server without team mode: it never refuses with these texts, and no person is stored for it.
import { useLayoutEffect, useSyncExternalStore } from 'react'
import { teamAccessEndedIn, type TeamAccessEnded } from '../../../../shared/team/team-access'

/** Written by the team sign-in page (`team-web-pages.ts`). */
const PERSON_KEY = 'orca.team.userId'
const ANSWER_WAIT_MS = 5_000

type Ended = TeamAccessEnded | 'checking' | null
let ended: Ended = null
const listeners = new Set<() => void>()

/** Someone who signed in before the sign-in page stored this is told why, too. */
export function rememberTeamPerson(userId: string): void {
  window.localStorage.setItem(PERSON_KEY, userId)
}

function setEnded(next: Ended): void {
  ended = next
  listeners.forEach((listener) => listener())
}

/** A call was refused: shows why when it was refused because this person's access ended. */
export function noteTeamRefusal(message: string): void {
  const reason = teamAccessEndedIn(message)
  if (reason && !ended) {
    setEnded(reason)
  }
}

/** The connection itself was refused, which carries no reason, so the server is asked for it. */
export async function noteTeamConnectionRefused(): Promise<void> {
  const userId = window.localStorage.getItem(PERSON_KEY)
  if (!userId || ended) {
    return
  }
  const access = await readAccess(userId)
  if (access) {
    setEnded(access)
  }
}

async function readAccess(userId: string): Promise<TeamAccessEnded | null> {
  try {
    const response = await fetch('/team/api/access', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ userId }),
      signal: AbortSignal.timeout(ANSWER_WAIT_MS)
    })
    const body: unknown = await response.json()
    const access = typeof body === 'object' && body && 'access' in body ? body.access : null
    if (access === 'suspended' || access === 'removed') {
      return access
    }
    return access ? 'signed-out' : null
  } catch {
    // Not a team server, or out of reach: the page Orca already has says that better.
    return null
  }
}

/** Why the person is locked out. `openedSignedOut`: this page opened without a stored connection. */
export function useTeamAccessEnded(openedSignedOut: boolean): Ended {
  const current = useSyncExternalStore(subscribe, () => ended)
  // Before the first paint, so the pairing page doesn't flash.
  useLayoutEffect(() => {
    if (openedSignedOut && !ended && window.localStorage.getItem(PERSON_KEY)) {
      setEnded('checking')
      void readAccess(window.localStorage.getItem(PERSON_KEY) ?? '').then(setEnded)
    }
  }, [openedSignedOut])
  return current
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
