import WebSocket, { type ClientOptions } from 'ws'
import { readFileSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

/** Overrides where Cloudflare Access service tokens for team servers are read from. */
export const TEAM_EDGE_ACCESS_FILE_ENV = 'ORCA_TEAM_EDGE_ACCESS_FILE'

export type EdgeAccessEntry = { host: string; clientId: string; clientSecret: string }

type CachedFile = { path: string; mtimeMs: number; size: number; entries: EdgeAccessEntry[] }
let cached: CachedFile | null = null

export function defaultEdgeAccessFilePath(env: NodeJS.ProcessEnv = process.env): string {
  return (
    env[TEAM_EDGE_ACCESS_FILE_ENV] || join(homedir(), '.config', 'orca-team', 'edge-access.json')
  )
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function toEntry(value: unknown): EdgeAccessEntry[] {
  if (!isRecord(value)) {
    return []
  }
  const { host, clientId, clientSecret } = value
  if (
    typeof host !== 'string' ||
    typeof clientId !== 'string' ||
    typeof clientSecret !== 'string'
  ) {
    return []
  }
  if (!host.trim() || !clientId || !clientSecret) {
    return []
  }
  return [{ host: host.trim().toLowerCase(), clientId, clientSecret }]
}

/** Parses `{ "entries": [{ "host", "clientId", "clientSecret" }] }`; malformed entries are dropped. */
export function parseEdgeAccessFile(text: string): EdgeAccessEntry[] {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return []
  }
  if (!isRecord(parsed) || !Array.isArray(parsed.entries)) {
    return []
  }
  return parsed.entries.flatMap(toEntry)
}

/** Headers for exactly the configured host over a secure scheme; tokens never go to other hosts or plaintext. */
export function edgeAccessHeadersFor(
  endpoint: string,
  entries: readonly EdgeAccessEntry[]
): Record<string, string> | null {
  let url: URL
  try {
    url = new URL(endpoint)
  } catch {
    return null
  }
  if (url.protocol !== 'wss:' && url.protocol !== 'https:') {
    return null
  }
  const host = url.hostname.toLowerCase()
  const entry = entries.find((candidate) => candidate.host === host)
  if (!entry) {
    return null
  }
  return { 'CF-Access-Client-Id': entry.clientId, 'CF-Access-Client-Secret': entry.clientSecret }
}

function loadEntries(path: string): EdgeAccessEntry[] {
  let stat: { mtimeMs: number; size: number }
  try {
    stat = statSync(path)
  } catch {
    cached = null
    return []
  }
  if (
    cached &&
    cached.path === path &&
    cached.mtimeMs === stat.mtimeMs &&
    cached.size === stat.size
  ) {
    return cached.entries
  }
  let entries: EdgeAccessEntry[] = []
  try {
    entries = parseEdgeAccessFile(readFileSync(path, 'utf8'))
  } catch {
    entries = []
  }
  cached = { path, mtimeMs: stat.mtimeMs, size: stat.size, entries }
  return entries
}

/** Adds Cloudflare Access service-token headers when the endpoint's host is configured. */
export function withTeamEdgeHeaders(endpoint: string, options: ClientOptions = {}): ClientOptions {
  const headers = edgeAccessHeadersFor(endpoint, loadEntries(defaultEdgeAccessFilePath()))
  if (!headers) {
    return options
  }
  return { ...options, headers: { ...options.headers, ...headers } }
}

/** `new WebSocket` for remote Orca runtimes, carrying the team's edge-access headers. */
export function openTeamEdgeWebSocket(endpoint: string, options?: ClientOptions): WebSocket {
  return new WebSocket(endpoint, withTeamEdgeHeaders(endpoint, options))
}
