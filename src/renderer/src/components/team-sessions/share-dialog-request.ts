import { useSyncExternalStore } from 'react'

let openTabId: string | null = null
const listeners = new Set<() => void>()

/** The menu that asks for the dialog is gone before the dialog opens, so the request lives here. */
export function requestShareDialog(tabId: string | null): void {
  openTabId = tabId
  listeners.forEach((listener) => listener())
}

export function useShareDialogRequested(tabId: string): boolean {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    () => openTabId === tabId
  )
}
