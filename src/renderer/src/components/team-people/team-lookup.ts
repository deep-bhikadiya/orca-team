// Orca Team: facts that many rows ask a team server for one by one, such as people's pictures. They are asked
// together, kept here, and asked again when the window or the connection comes back. Any other Orca server
// refuses the question, so nothing changes there.
import { useCallback, useSyncExternalStore } from 'react'
import { isWebClientLocation } from '@/app-shell/platform/web-client-location'
import { subscribeRuntimeHostContactRegained } from '@/runtime/hosts/connections/runtime-host-contact-regained'
import { onRuntimeEnvironmentsRetired } from '@/runtime/rpc/environment-revisions/runtime-environment-revision'
import { useAppStore } from '@/store'
import type { RuntimeClientTarget } from '#shared/remote-runtime/host-catalog/runtime-client-target'

const BATCH_MS = 50
/** Coming back to the window sooner than this asks nothing. */
const FRESH_MS = 60_000

type Host<T> = {
  target: RuntimeClientTarget
  known: Map<string, T>
  askedAt: Map<string, number>
  waiting: Set<string>
  /** Ids that were set here while a question was under way: its answer is older. */
  setHere: Map<string, number>
}

type LookupOptions<T> = {
  maxPerCall: number
  /** The answers by id. One it leaves out stays as it was. */
  read: (
    target: RuntimeClientTarget,
    ids: readonly string[],
    known: ReadonlyMap<string, T>
  ) => Promise<ReadonlyMap<string, T>>
}

/** A browser is served by its one server, whichever way a row names it. The desktop app itself has no team. */
function teamTarget(target: RuntimeClientTarget | null): RuntimeClientTarget | null {
  if (isWebClientLocation()) {
    return { kind: 'local' }
  }
  return target?.kind === 'environment' ? target : null
}

const keyOf = (target: RuntimeClientTarget): string =>
  target.kind === 'environment' ? target.environmentId : ''

export class TeamLookup<T> {
  private hosts = new Map<string, Host<T>>()
  private readonly listeners = new Set<() => void>()
  private turn = 0
  private watchesWindow = false

  constructor(private readonly options: LookupOptions<T>) {
    // Someone who logged out here leaves no names and pictures behind.
    onRuntimeEnvironmentsRetired((ids) => ids.forEach((id) => this.hosts.delete(id)))
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  get(target: RuntimeClientTarget | null, id: string | null | undefined): T | undefined {
    const at = teamTarget(target)
    return at && id ? this.hosts.get(keyOf(at))?.known.get(id) : undefined
  }

  want(target: RuntimeClientTarget | null, id: string | null | undefined): void {
    const at = teamTarget(target)
    if (!at || !id) {
      return
    }
    const host = this.hostOf(at)
    if (!host.askedAt.has(id)) {
      this.askSoon(host, [id])
    }
  }

  /** What this window itself just changed on the server. */
  set(target: RuntimeClientTarget, id: string, value: T): void {
    const at = teamTarget(target)
    if (at) {
      const host = this.hostOf(at)
      host.known.set(id, value)
      host.setHere.set(id, ++this.turn)
      this.notify()
    }
  }

  forget(): void {
    this.hosts = new Map()
    this.notify()
  }

  private hostOf(target: RuntimeClientTarget): Host<T> {
    const key = keyOf(target)
    const existing = this.hosts.get(key)
    if (existing) {
      return existing
    }
    const host: Host<T> = {
      target,
      known: new Map(),
      askedAt: new Map(),
      waiting: new Set(),
      setHere: new Map()
    }
    this.hosts.set(key, host)
    const environments =
      target.kind === 'environment'
        ? [target.environmentId]
        : useAppStore.getState().runtimeEnvironments.map(({ id }) => id)
    // The server drops a person's connections when what they may see changes, so contact again means ask again.
    for (const environmentId of environments) {
      subscribeRuntimeHostContactRegained(environmentId, () => this.askAgain(key, 0))
    }
    if (!this.watchesWindow) {
      this.watchesWindow = true
      window.addEventListener('focus', () => {
        for (const each of this.hosts.keys()) {
          this.askAgain(each, FRESH_MS)
        }
      })
    }
    return host
  }

  private askAgain(key: string, olderThan: number): void {
    const host = this.hosts.get(key)
    if (host) {
      const before = Date.now() - olderThan
      this.askSoon(
        host,
        [...host.askedAt].flatMap(([id, at]) => (at <= before ? [id] : []))
      )
    }
  }

  private askSoon(host: Host<T>, ids: readonly string[]): void {
    if (ids.length === 0) {
      return
    }
    if (host.waiting.size === 0) {
      setTimeout(() => void this.ask(host), BATCH_MS)
    }
    const now = Date.now()
    for (const id of ids) {
      host.askedAt.set(id, now)
      host.waiting.add(id)
    }
  }

  private async ask(host: Host<T>): Promise<void> {
    const ids = [...host.waiting]
    host.waiting.clear()
    for (let at = 0; at < ids.length; at += this.options.maxPerCall) {
      const turn = this.turn
      const answers = await this.options
        .read(host.target, ids.slice(at, at + this.options.maxPerCall), host.known)
        .catch(() => null)
      if (!answers) {
        return
      }
      for (const [id, value] of answers) {
        if ((host.setHere.get(id) ?? 0) <= turn) {
          host.known.set(id, value)
        }
      }
      this.notify()
    }
  }

  private notify(): void {
    this.listeners.forEach((listener) => listener())
  }
}

/** Undefined until the server has answered, and on servers that don't know. */
export function useTeamLookup<T>(
  lookup: TeamLookup<T>,
  target: RuntimeClientTarget | null,
  id: string | null | undefined
): T | undefined {
  const environmentId = target?.kind === 'environment' ? target.environmentId : null
  const subscribe = useCallback(
    (listener: () => void) => {
      lookup.want(environmentId ? { kind: 'environment', environmentId } : null, id)
      return lookup.subscribe(listener)
    },
    [environmentId, id, lookup]
  )
  return useSyncExternalStore(subscribe, () => lookup.get(target, id))
}
