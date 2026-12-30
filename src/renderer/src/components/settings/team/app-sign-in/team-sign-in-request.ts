// Orca Team: which sign-in dialog is open. Menus and toasts that ask for it are gone before it opens.
import { create } from 'zustand'

export type TeamSignInServer = { id: string; name: string }

type TeamSignInRequest = {
  /** A saved server to sign in to again; without one the person gives the address. */
  server?: TeamSignInServer
}

export const useTeamSignInRequest = create<{ request: TeamSignInRequest | null }>()(() => ({
  request: null
}))

export function requestTeamSignIn(server?: TeamSignInServer): void {
  useTeamSignInRequest.setState({ request: server ? { server } : {} })
}

export function closeTeamSignIn(): void {
  useTeamSignInRequest.setState({ request: null })
}

/** Only the desktop app signs in by itself. A browser does so on the server's own page. */
export function canSignInFromApp(): boolean {
  return window.api.runtimeEnvironments.teamSignIn !== undefined
}

const WITHOUT_SERVER_KEY = 'orca.team.withoutServer'

/** Whether the person chose to use this app without a team server, which a fresh app asks only once. */
export const usesNoTeamServer = (): boolean => localStorage.getItem(WITHOUT_SERVER_KEY) !== null
export const rememberNoTeamServer = (): void => localStorage.setItem(WITHOUT_SERVER_KEY, '1')

const LAST_ADDRESS_KEY = 'orca.team.lastServerAddress'

/** The server that this computer used last, so that nobody types its address twice. */
export const lastTeamServerAddress = (): string => localStorage.getItem(LAST_ADDRESS_KEY) ?? ''

export function rememberTeamServerAddress(origin: string): void {
  // The scheme says something only where it is not the usual one.
  localStorage.setItem(LAST_ADDRESS_KEY, origin.replace(/^https:\/\//, ''))
}
