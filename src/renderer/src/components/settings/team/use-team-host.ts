// Orca Team: finds the connected team servers and who this person is on each.
import { noteTeamMemberHost } from '@/runtime/team/team-admins-only'
import { noteTeamProjectPlaces } from '@/runtime/team/team-project-places'
import { useEffect, useMemo, useState } from 'react'
import { isWebClientLocation } from '@/app-shell/platform/web-client-location'
import { subscribeRuntimeHostContactRegained } from '@/runtime/hosts/connections/runtime-host-contact-regained'
import { getRuntimeTargetHostId } from '@/runtime/rpc/targets/runtime-client-target'
import { useRuntimeStatusByEnvironmentId } from '@/store/slices/runtime-status/views/use-runtime-status-view'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { toRuntimeExecutionHostId } from '../../../../../shared/execution-host/execution-host'
import { isRuntimeHostPairingRefused } from '../../../../../shared/remote-runtime/host-status/runtime-host-status'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { canManageTeam, readTeamMe, type TeamMe } from './team-client'

export type TeamHost = { target: RuntimeClientTarget; me: TeamMe }

/** The last answers, so a menu that opens again shows its row at once. */
let knownHosts: ReadonlyMap<string, TeamHost> = new Map()

/** The picked host if it is one of these team servers, else the first. */
export function pickTeamHost(
  hosts: readonly TeamHost[],
  picked?: RuntimeClientTarget
): TeamHost | null {
  const wanted = picked && getRuntimeTargetHostId(picked)
  return hosts.find((host) => getRuntimeTargetHostId(host.target) === wanted) ?? hosts[0] ?? null
}

/** The team server to manage: the picked host if this person administers it, else the first such. */
export function useTeamHost(enabled: boolean, picked?: RuntimeClientTarget): TeamHost | null {
  const hosts = useTeamHosts(enabled)
  return pickTeamHost(
    hosts.filter((host) => canManageTeam(host.me)),
    picked
  )
}

/** Every connected team server this person has an account on. */
export function useTeamHosts(enabled: boolean): readonly TeamHost[] {
  // A browser is served by its one server, which answers its local calls.
  const isWebClient = isWebClientLocation()
  const hostIds = useAppStoreKey('runtimeEnvironments', (environments) =>
    environments.map((environment) => environment.id).join('\n')
  )
  const targets = useMemo<RuntimeClientTarget[]>(
    () =>
      isWebClient
        ? [{ kind: 'local' }]
        : hostIds
            .split('\n')
            .filter(Boolean)
            .map((environmentId) => ({ kind: 'environment', environmentId })),
    [hostIds, isWebClient]
  )
  const [hosts, setHosts] = useState(knownHosts)

  useEffect(() => {
    if (!enabled) {
      return
    }
    let live = true
    const probe = (target: RuntimeClientTarget): void => {
      // Any other Orca server refuses the call.
      void readTeamMe(target)
        .catch(() => null)
        .then((me) => {
          if (live) {
            noteTeamMemberHost(target, me?.user.role === 'member')
            noteTeamProjectPlaces(target, me?.projectPlaces)
            const key = getRuntimeTargetHostId(target)
            const next = new Map(knownHosts)
            if (me) {
              next.set(key, { target, me })
            } else {
              next.delete(key)
            }
            knownHosts = next
            setHosts(next)
          }
        })
    }
    targets.forEach(probe)
    // The server drops a person's connections when what they may do changes, so ask again each time.
    const unsubscribe = hostIds
      .split('\n')
      .filter(Boolean)
      .map((environmentId) =>
        subscribeRuntimeHostContactRegained(environmentId, () =>
          probe(isWebClient ? { kind: 'local' } : { kind: 'environment', environmentId })
        )
      )
    return () => {
      live = false
      unsubscribe.forEach((stop) => stop())
    }
  }, [enabled, hostIds, isWebClient, targets])

  // A server that no longer lets this person in has nothing to manage; its last answer is stale.
  const refused = useRefusedHostIds()
  return useMemo(
    () =>
      targets.flatMap((target) => {
        const id = getRuntimeTargetHostId(target)
        return refused.includes(id) ? [] : (hosts.get(id) ?? [])
      }),
    [hosts, refused, targets]
  )
}

function useRefusedHostIds(): readonly string[] {
  const statuses = useRuntimeStatusByEnvironmentId()
  const ids = [...statuses]
    .filter(([, entry]) => isRuntimeHostPairingRefused(entry))
    .map(([environmentId]) => toRuntimeExecutionHostId(environmentId))
    .join('\n')
  return useMemo(() => ids.split('\n'), [ids])
}
