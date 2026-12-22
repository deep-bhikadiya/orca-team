// Orca Team: ends a person's sign-in in this browser. Everything of Orca's on this address is theirs
// until then, so all of it goes.
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { ORCA_APP_RESTART_STARTED_EVENT } from '../../../../shared/updater/updater-renderer-events'
import { closeActiveRuntimeClients } from '../runtime/client/web-runtime-session'

/** The page clears storage again: this one still saves its session while it closes. */
export const TEAM_SIGNED_OUT_PATH = '/team/sign-in?signed-out'
const CHANNEL = 'orca-team-signed-out'
const DELETE_WAIT_MS = 1_000

/** Ends the sign-in on the server. This browser's connection is refused from then on. */
export const endTeamSignIn = (): Promise<unknown> =>
  callRuntimeRpc({ kind: 'local' }, 'team.account.signOut', undefined, { timeoutMs: 10_000 })

/** Forgets the person in this browser, its other tabs included, and shows the sign-in page. */
export async function leaveToTeamSignIn(): Promise<void> {
  closeActiveRuntimeClients()
  otherTabs()?.postMessage(null)
  await forgetBrowserData()
  openSignInPage()
}

/** Another tab logged out: this one shows the same person, so it leaves too. */
export function followTeamSignOut(): void {
  otherTabs()?.addEventListener('message', openSignInPage)
}

let channel: BroadcastChannel | null = null

// One per page: a second one here would hear this page's own message.
function otherTabs(): BroadcastChannel | null {
  channel ??= typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(CHANNEL)
  return channel
}

function openSignInPage(): void {
  // Skips the unsaved-changes prompt, which could keep a signed-out page open.
  window.dispatchEvent(new Event(ORCA_APP_RESTART_STARTED_EVENT))
  window.location.replace(TEAM_SIGNED_OUT_PATH)
}

async function forgetBrowserData(): Promise<void> {
  window.localStorage.clear()
  window.sessionStorage.clear()
  const databases: IDBDatabaseInfo[] =
    (await window.indexedDB?.databases?.().catch(() => undefined)) ?? []
  await Promise.race([
    Promise.all(databases.map(({ name }) => (name ? deleteDatabase(name) : undefined))),
    // Another tab may still hold one open; the delete then finishes when that tab leaves.
    new Promise((resolve) => setTimeout(resolve, DELETE_WAIT_MS))
  ])
}

function deleteDatabase(name: string): Promise<void> {
  return new Promise((resolve) => {
    const request = window.indexedDB.deleteDatabase(name)
    request.onsuccess = () => resolve()
    request.onerror = () => resolve()
  })
}
