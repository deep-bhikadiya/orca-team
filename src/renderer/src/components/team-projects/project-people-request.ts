import { useSyncExternalStore } from 'react'
import type { TeamHost } from '../settings/team/use-team-host'

export type ProjectPeopleRequest = {
  host: TeamHost
  projectId: string
  name: string
  dialog: 'people' | 'github'
}

let open: ProjectPeopleRequest | null = null
const listeners = new Set<() => void>()

/** The menu that asks for the dialog is gone before the dialog opens, so the request lives here. */
export function requestProjectPeople(request: ProjectPeopleRequest | null): void {
  open = request
  listeners.forEach((listener) => listener())
}

const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export const useProjectPeopleRequest = (): ProjectPeopleRequest | null =>
  useSyncExternalStore(subscribe, () => open)
