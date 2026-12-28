import { useSyncExternalStore } from 'react'
import type { RuntimeClientTarget } from '../../../../shared/remote-runtime/host-catalog/runtime-client-target'

export type TeamPreviewsRequest = {
  target: RuntimeClientTarget
  projectId: string
  name: string
  /** The app and page of the link someone clicked. */
  link?: { port: number; path: string }
}

let open: TeamPreviewsRequest | null = null
const listeners = new Set<() => void>()

/** The menu or link that asks for the dialog may be gone before it opens, so the request lives here. */
export function requestTeamPreviews(request: TeamPreviewsRequest | null): void {
  open = request
  listeners.forEach((listener) => listener())
}

const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export const useTeamPreviewsRequest = (): TeamPreviewsRequest | null =>
  useSyncExternalStore(subscribe, () => open)
