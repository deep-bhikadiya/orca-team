// Orca Team: messages between the team store worker and its client. Electron-free.
import type { TeamStoreErrorCode } from './team-store-error'

export type TeamStoreWorkerRequest = {
  id: number
  /** The store's file: one per profile. */
  path: string
  op: string
  args: unknown[]
}

export type TeamStoreWorkerResponse =
  | { id: number; ok: true; value: unknown }
  /** `code` carries the store's own refusal to the caller. */
  | { id: number; ok: false; error: string; code?: TeamStoreErrorCode }
