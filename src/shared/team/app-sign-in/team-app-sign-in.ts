import type { PublicKnownRuntimeEnvironment } from '../../remote-runtime/host-catalog/runtime-environments'
import type { RemotePairingFailure } from '../../remote-runtime/pairing/remote-pairing-verification'
import type { TeamServerAddressProblem } from './team-server-address'

/** Orca Team: signing in to a team server from inside the desktop app. */
export type TeamAppSignInRequest = {
  /** The server's address, or an invite link. */
  address: string
  email: string
  password: string
  /** The name of the account that an invite link makes. */
  displayName?: string
  /** A saved server to sign in to again. It keeps its name and what is open on it. */
  environmentId?: string
  /** Who used each saved server before, by its id. */
  knownPeople?: Readonly<Record<string, readonly string[]>>
}

export type TeamAppSignInFailure =
  | { problem: 'address'; detail: TeamServerAddressProblem }
  | { problem: 'unreachable' | 'not-team-server' | 'not-set-up'; origin: string }
  /** `message` is a refusal that `edgeAccessRefusalIn` reads. */
  | { problem: 'edge-access'; endpoint: string; message: string }
  | { problem: 'credentials' | 'rate-limited' | 'email-taken' }
  /** The server's own words. `invite`: the invite link can't be used. */
  | { problem: 'invite' | 'refused'; message: string }
  /** The password was right, but this computer still holds what someone else had open on the server.
   *  `accountCreated`: the invite is used up, so the next try is a plain sign-in. */
  | { problem: 'other-person'; environmentId: string; name: string; accountCreated: boolean }
  /** Signed in, but the app could not connect. */
  | { problem: 'connection'; failure: RemotePairingFailure; accountCreated: boolean }

export type TeamAppSignInResult =
  | {
      ok: true
      environment: PublicKnownRuntimeEnvironment
      /** Where the server was found, to offer it again after logging out. */
      origin: string
      displayName: string
      /** The server was saved before and kept its name. */
      updatedExisting: boolean
    }
  | ({ ok: false } & TeamAppSignInFailure)
