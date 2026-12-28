// Bounds how many not-yet-authenticated connections one source may hold, so one host cannot fill the listener's global caps.
import type { Socket } from 'node:net'
import { classifyNetworkSource, networkSourceKey } from './network-source-class'

// Generous: desktop clients open one socket per subscription and may reconnect them together.
export const MAX_UNAUTHENTICATED_CONNECTIONS_PER_SOURCE = 64
const REFUSAL_LOG_INTERVAL_MS = 60 * 60_000

type TrackedSocket = { key: string; authenticated: boolean; forgotten?: boolean }

export class UnauthenticatedSourceCap {
  private readonly pending = new Map<string, number>()
  private readonly authenticated = new Map<string, number>()
  private readonly tracked = new WeakMap<Socket, TrackedSocket>()
  private lastRefusalLogAt = Number.NEGATIVE_INFINITY

  constructor(
    private readonly maxPerSource = MAX_UNAUTHENTICATED_CONNECTIONS_PER_SOURCE,
    private readonly now: () => number = Date.now,
    private readonly log: (message: string) => void = console.warn
  ) {}

  /** False when the caller must drop this freshly accepted socket. */
  admit(socket: Socket): boolean {
    const key = networkSourceKey(socket.remoteAddress)
    // Loopback is this machine (and SSH port-forwards); an address-less socket has already closed.
    if (key === null || classifyNetworkSource(socket.remoteAddress) === 'loopback') {
      return true
    }
    const pending = this.pending.get(key) ?? 0
    // A source already holding a credential-proven socket is a client, not a slot filler.
    if (pending >= this.maxPerSource && !this.authenticated.has(key)) {
      this.logRefusal(key)
      return false
    }
    this.pending.set(key, pending + 1)
    const entry: TrackedSocket = { key, authenticated: false }
    this.tracked.set(socket, entry)
    socket.once('close', () => this.release(entry))
    return true
  }

  noteAuthenticated(socket: Socket): void {
    const entry = this.tracked.get(socket)
    if (!entry || entry.authenticated) {
      return
    }
    this.forget(socket)
    entry.authenticated = true
    this.authenticated.set(entry.key, (this.authenticated.get(entry.key) ?? 0) + 1)
  }

  /** Orca Team: something else limits this socket from now on. */
  forget(socket: Socket): void {
    const entry = this.tracked.get(socket)
    if (entry && !entry.authenticated && !entry.forgotten) {
      entry.forgotten = true
      decrement(this.pending, entry.key)
    }
  }

  /** Orca Team: takes back `forget`. False when the caller must drop the socket, as in `admit`. */
  recount(socket: Socket): boolean {
    const entry = this.tracked.get(socket)
    if (!entry?.forgotten || entry.authenticated) {
      return true
    }
    const pending = this.pending.get(entry.key) ?? 0
    if (pending >= this.maxPerSource && !this.authenticated.has(entry.key)) {
      return false
    }
    entry.forgotten = false
    this.pending.set(entry.key, pending + 1)
    return true
  }

  private release(entry: TrackedSocket): void {
    if (entry.authenticated) {
      decrement(this.authenticated, entry.key)
    } else if (!entry.forgotten) {
      decrement(this.pending, entry.key)
    }
  }

  private logRefusal(key: string): void {
    const now = this.now()
    if (now - this.lastRefusalLogAt < REFUSAL_LOG_INTERVAL_MS) {
      return
    }
    this.lastRefusalLogAt = now
    this.log(
      `[ws-transport] Refusing connections from ${key}: it already holds ${this.maxPerSource} that have not authenticated. Further refusals this hour are not logged.`
    )
  }
}

function decrement(counts: Map<string, number>, key: string): void {
  const next = (counts.get(key) ?? 0) - 1
  if (next > 0) {
    counts.set(key, next)
  } else {
    counts.delete(key)
  }
}
