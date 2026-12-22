// Orca Team: finds the connected team server this person administers.
import { useEffect, useMemo, useState } from 'react'
import { isWebClientLocation } from '@/app-shell/platform/web-client-location'
import { subscribeRuntimeHostContactRegained } from '@/runtime/hosts/connections/runtime-host-contact-regained'
import { getRuntimeTargetHostId } from '@/runtime/rpc/targets/runtime-client-target'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { canManageTeam, readTeamMe, type TeamMe } from './team-client'

export type TeamHost = { target: RuntimeClientTarget; me: TeamMe }

const NO_HOSTS: ReadonlyMap<string, TeamHost> = new Map()

/** The team server to manage: the picked host if it is one, else the first paired one. */
export function useTeamHost(enabled: boolean, picked?: RuntimeClientTarget): TeamHost | null {
  // A browser is served by its one server, which answers its local calls.
  const isWebClient = isWebClientLocation()
  const hostIds = useAppStoreKey('runtimeEnvironments', (environments) =>
    isWebClient ? '' : environments.map((environment) => environment.id).join('\n')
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
  const [hosts, setHosts] = useState(NO_HOSTS)

  useEffect(() => {
    if (!enabled) {
      return
    }
    let live = true
    const probe = (target: RuntimeClientTarget): void => {
      // Any other Orca server refuses the call, which means the same as not being an admin.
      void readTeamMe(target)
        .then((me) => (canManageTeam(me) ? me : null))
        .catch(() => null)
        .then((me) => {
          if (live) {
            const key = getRuntimeTargetHostId(target)
            setHosts((current) => {
              const next = new Map(current)
              if (me) {
                next.set(key, { target, me })
              } else {
                next.delete(key)
              }
              return next
            })
          }
        })
    }
    targets.forEach(probe)
    const unsubscribe = targets.flatMap((target) =>
      target.kind === 'environment'
        ? [subscribeRuntimeHostContactRegained(target.environmentId, () => probe(target))]
        : []
    )
    return () => {
      live = false
      unsubscribe.forEach((stop) => stop())
    }
  }, [enabled, targets])

  const wanted = isWebClient || !picked ? null : getRuntimeTargetHostId(picked)
  return useMemo(() => {
    const known = targets.flatMap((target) => hosts.get(getRuntimeTargetHostId(target)) ?? [])
    return (wanted && hosts.get(wanted)) || known[0] || null
  }, [hosts, targets, wanted])
}
