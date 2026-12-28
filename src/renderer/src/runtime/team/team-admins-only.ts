// Orca Team: whether a control changes a team server that only its admins may change.
import { useSyncExternalStore } from 'react'
import { isWebClientLocation } from '@/app-shell/platform/web-client-location'
import { getRuntimeTargetHostId } from '@/runtime/rpc/targets/runtime-client-target'
import { useTranslate } from '@/i18n/use-translate'
import type { RuntimeClientTarget } from '../../../../shared/remote-runtime/host-catalog/runtime-client-target'

const LOCAL: RuntimeClientTarget = { kind: 'local' }

/** The team servers where this person is a plain member, as `team.me` last said. */
let memberHosts: ReadonlySet<string> = new Set()
const listeners = new Set<() => void>()

export function noteTeamMemberHost(target: RuntimeClientTarget, isMember: boolean): void {
  const host = getRuntimeTargetHostId(target)
  if (memberHosts.has(host) === isMember) {
    return
  }
  const next = new Set(memberHosts)
  if (isMember) {
    next.add(host)
  } else {
    next.delete(host)
  }
  memberHosts = next
  listeners.forEach((listener) => listener())
}

export const isTeamMemberHost = (target: RuntimeClientTarget): boolean =>
  memberHosts.has(getRuntimeTargetHostId(target))

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** Follows the role: every row using this unlocks or locks when `team.me` answers differently. */
export function useTeamMemberHosts(): (target: RuntimeClientTarget) => boolean {
  const hosts = useSyncExternalStore(subscribe, () => memberHosts)
  return (target) => hosts.has(getRuntimeTargetHostId(isWebClientLocation() ? LOCAL : target))
}

export type TeamAdminsOnlyScope = {
  target?: RuntimeClientTarget | null
  /** Set where a browser's "this device" means its server, not a setting the browser keeps itself. */
  onServer?: boolean
}

export function useTeamAdminsOnly({ target: host, onServer }: TeamAdminsOnlyScope): boolean {
  const isMemberOn = useTeamMemberHosts()
  const target = host ?? LOCAL
  return isMemberOn(target) && (target.kind !== 'local' || onServer === true)
}

/** Why the control is off, or null while this person may use it. */
export function useTeamAdminsOnlyNote(scope: TeamAdminsOnlyScope): string | null {
  const t = useTranslate()
  return useTeamAdminsOnly(scope)
    ? t('components.settings.team.adminsOnly', 'Only team admins can change this.')
    : null
}
