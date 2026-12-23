// Orca Team: the folders where a member may keep projects on a team server, as `team.me` last said.
import { useSyncExternalStore } from 'react'
import { isWebClientLocation } from '@/app-shell/platform/web-client-location'
import { getRuntimeTargetHostId } from '@/runtime/rpc/targets/runtime-client-target'
import { isPathInsideOrEqual } from '../../../../shared/file-access/cross-platform-path'
import type { RuntimeClientTarget } from '../../../../shared/remote-runtime/host-catalog/runtime-client-target'

let placesByHost: ReadonlyMap<string, readonly string[]> = new Map()
const listeners = new Set<() => void>()

export function noteTeamProjectPlaces(
  target: RuntimeClientTarget,
  places: readonly string[] | undefined
): void {
  const host = getRuntimeTargetHostId(target)
  if ((placesByHost.get(host) ?? []).join('\n') === (places ?? []).join('\n')) {
    return
  }
  const next = new Map(placesByHost)
  if (places?.length) {
    next.set(host, places)
  } else {
    next.delete(host)
  }
  placesByHost = next
  listeners.forEach((listener) => listener())
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** Null where this person may use any folder. */
export function useTeamProjectPlaces(
  environmentId: string | null | undefined
): readonly string[] | null {
  const places = useSyncExternalStore(subscribe, () => placesByHost)
  if (!environmentId?.trim()) {
    return null
  }
  const target: RuntimeClientTarget = isWebClientLocation()
    ? { kind: 'local' }
    : { kind: 'environment', environmentId }
  return places.get(getRuntimeTargetHostId(target)) ?? null
}

/** Whether a project may go in (`makeIn`) or be opened from (`open`) this folder. */
export function isTeamProjectPlace(
  places: readonly string[] | null,
  path: string,
  use: 'open' | 'makeIn'
): boolean {
  const asked = path.trim()
  // The server spells out ~ and decides.
  if (!places || !asked.startsWith('/')) {
    return true
  }
  return places.some(
    (place) =>
      isPathInsideOrEqual(place, asked) && (use === 'makeIn' || !isPathInsideOrEqual(asked, place))
  )
}
