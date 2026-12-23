import { useSyncExternalStore } from 'react'
import type { TeamHost } from '../settings/team/use-team-host'

export type ProjectPeopleRequest = {
  host: TeamHost
  projectId: string
  name: string
  dialog: 'people' | 'github'
}

let open: { headerKey: string; request: ProjectPeopleRequest } | null = null
const listeners = new Set<() => void>()

/** The menu that asks for the dialog is gone before the dialog opens, so the request lives here. */
export function requestProjectPeople(
  headerKey: string,
  request: ProjectPeopleRequest | null
): void {
  open = request && { headerKey, request }
  listeners.forEach((listener) => listener())
}

const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export const useProjectPeopleRequest = (headerKey: string): ProjectPeopleRequest | null =>
  useSyncExternalStore(subscribe, () => (open?.headerKey === headerKey ? open.request : null))
