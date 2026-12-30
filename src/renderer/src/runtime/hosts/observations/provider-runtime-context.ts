import { useSyncExternalStore } from 'react'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import type { GlobalSettings } from '../../../../../shared/settings/global-settings-types'
import { createListenerSet } from '../../../../../shared/collections/listener-set'

export function getProviderRuntimeContextKey(
  settings: Pick<GlobalSettings, 'activeRuntimeEnvironmentId'> | null | undefined
): string {
  return getEnvironmentRuntimeContextKey(settings?.activeRuntimeEnvironmentId?.trim() || null)
}

/** Context key for an explicit owner; `null` is this app. */
export function getEnvironmentRuntimeContextKey(environmentId: string | null): string {
  return `${getEnvironmentRuntimeIdentityKey(environmentId)}#${providerRuntimeSessionGeneration}`
}

/** The owner without the session generation, for preferences that must outlive a reconnect. */
export function getEnvironmentRuntimeIdentityKey(environmentId: string | null): string {
  return environmentId ? `runtime:${environmentId}` : 'local'
}

/** Whether a context key from {@link getEnvironmentRuntimeContextKey} names a paired server. */
export function isEnvironmentRuntimeContextKey(key: string | null | undefined): boolean {
  return key?.startsWith('runtime:') ?? false
}

/** The owner that a context key from {@link getEnvironmentRuntimeContextKey} names. */
export function runtimeContextKeyOwner(key: string | null | undefined): RuntimeClientTarget {
  return key && isEnvironmentRuntimeContextKey(key)
    ? {
        kind: 'environment',
        environmentId: key.slice('runtime:'.length, key.lastIndexOf('#'))
      }
    : { kind: 'local' }
}

let providerRuntimeSessionGeneration = 0
const providerRuntimeSessionGenerationListeners = createListenerSet()

export const subscribeProviderRuntimeSessionGeneration =
  providerRuntimeSessionGenerationListeners.subscribe

export function getProviderRuntimeSessionGeneration(): number {
  return providerRuntimeSessionGeneration
}

export function useProviderRuntimeSessionGeneration(): number {
  return useSyncExternalStore(
    subscribeProviderRuntimeSessionGeneration,
    getProviderRuntimeSessionGeneration,
    getProviderRuntimeSessionGeneration
  )
}

export function useEnvironmentRuntimeContextKey(environmentId: string | null): string {
  const generation = useProviderRuntimeSessionGeneration()
  return `${getEnvironmentRuntimeIdentityKey(environmentId)}#${generation}`
}

export function bumpProviderRuntimeSessionGeneration(): number {
  providerRuntimeSessionGeneration += 1
  providerRuntimeSessionGenerationListeners.notify()
  return providerRuntimeSessionGeneration
}

export function resetProviderRuntimeSessionGenerationForTests(): void {
  providerRuntimeSessionGeneration = 0
  providerRuntimeSessionGenerationListeners.notify()
}
