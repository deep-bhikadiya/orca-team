import type { RemotePairingFailure } from '../remote-runtime/pairing/remote-pairing-verification'

/** Orca Team: the account that a pairing link signs in to; null on a server without accounts. */
export type PairingLinkAccount = { ok: true; email: string | null } | RemotePairingFailure
