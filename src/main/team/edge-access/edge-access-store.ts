// Orca Team: Cloudflare Access tokens entered in the desktop app, sealed with the OS keychain.
import { randomUUID } from 'node:crypto'
import { readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { renameFileWithWindowsRetryAsync } from '../../../shared/file-write/windows-retry-file-operations'
import { getSecretStore, hasSecretStore } from '../../../shared/secure-storage/secret-store'
import {
  edgeAccessFileEntry,
  setAppEdgeAccessEntries,
  type EdgeAccessEntry
} from '../../../shared/team/edge-access-headers'
import type { EdgeAccessSave, EdgeAccessStatus } from '../../../shared/team/edge-access-api'

/** `sealed` holds the host too, so a secret copied under another host does not open. */
type SealedEntry = { host: string; clientId: string; sealed: string }

const CLIENT_ID_MAX = 200
const CLIENT_SECRET_MAX = 500

function isSealedEntry(value: unknown): value is SealedEntry {
  return (
    typeof value === 'object' &&
    value !== null &&
    'host' in value &&
    typeof value.host === 'string' &&
    'clientId' in value &&
    typeof value.clientId === 'string' &&
    'sealed' in value &&
    typeof value.sealed === 'string'
  )
}

/** The dashboard copies a token as a whole header line; the header name is dropped. */
function headerValue(text: string, name: string, max: number): string {
  const value = text.trim().replace(new RegExp(`^${name}:\\s*`, 'i'), '')
  if (!/^[\x21-\x7e]+$/.test(value) || value.length > max) {
    throw new Error(`That does not look like a ${name}.`)
  }
  return value
}

function hostOf(endpoint: string): string {
  const url = new URL(endpoint)
  if (url.protocol !== 'wss:' && url.protocol !== 'https:') {
    throw new Error('Orca sends an access token only over a secure connection (wss://).')
  }
  return url.hostname.toLowerCase()
}

function protectionGap(): string | null {
  if (!hasSecretStore() || !getSecretStore().isEncryptionAvailable()) {
    return 'The OS keychain is unavailable.'
  }
  return getSecretStore().describeProtectionGap()
}

export class EdgeAccessStore {
  private entries: SealedEntry[] = []
  private readonly opened = new Map<string, EdgeAccessEntry>()
  private saving: Promise<unknown> = Promise.resolve()

  constructor(private readonly path: string) {}

  static in(userDataPath: string): EdgeAccessStore {
    return new EdgeAccessStore(join(userDataPath, 'team-edge-access.json'))
  }

  async load(): Promise<void> {
    let stored: unknown
    try {
      stored = JSON.parse(await readFile(this.path, 'utf8'))
    } catch {
      return
    }
    const list =
      typeof stored === 'object' && stored !== null && 'entries' in stored ? stored.entries : null
    this.entries = Array.isArray(list) ? list.filter(isSealedEntry) : []
    for (const entry of this.entries) {
      const secret = await unseal(entry)
      if (secret) {
        this.opened.set(entry.host, { ...entry, clientSecret: secret })
      }
    }
    this.publish()
  }

  async read(endpoint: string): Promise<EdgeAccessStatus> {
    const host = hostOf(endpoint)
    const saved = this.entries.find((entry) => entry.host === host)
    if (saved) {
      const source = this.opened.has(host) ? 'app' : 'unreadable'
      return { host, source, clientId: saved.clientId }
    }
    const inFile = await edgeAccessFileEntry(host)
    return { host, source: inFile ? 'file' : null, clientId: inFile?.clientId ?? null }
  }

  async save(token: EdgeAccessSave): Promise<EdgeAccessStatus> {
    const host = hostOf(token.endpoint)
    const clientId = headerValue(token.clientId, 'CF-Access-Client-Id', CLIENT_ID_MAX)
    const clientSecret = headerValue(
      token.clientSecret,
      'CF-Access-Client-Secret',
      CLIENT_SECRET_MAX
    )
    const gap = protectionGap()
    if (gap) {
      throw new Error(`Orca did not save the token, because it can't store it encrypted. ${gap}`)
    }
    const sealed = getSecretStore()
      .encryptString(JSON.stringify([host, clientSecret]))
      .toString('base64')
    await this.write(host, { host, clientId, sealed })
    this.opened.set(host, { host, clientId, clientSecret })
    this.publish()
    return this.read(token.endpoint)
  }

  async remove(endpoint: string): Promise<EdgeAccessStatus> {
    const host = hostOf(endpoint)
    await this.write(host, null)
    this.opened.delete(host)
    this.publish()
    return this.read(endpoint)
  }

  /** One write at a time, and memory follows the disk, so a failed write changes nothing. */
  private write(host: string, entry: SealedEntry | null): Promise<void> {
    const next = this.saving.then(async () => {
      const entries = this.entries.filter((candidate) => candidate.host !== host)
      if (entry) {
        entries.push(entry)
      }
      await writePrivateFile(this.path, JSON.stringify({ version: 1, entries }, null, 2))
      this.entries = entries
    })
    this.saving = next.catch(() => undefined)
    return next
  }

  private publish(): void {
    setAppEdgeAccessEntries([...this.opened.values()])
  }
}

/** Replaces the file in one step, readable only by this user. */
async function writePrivateFile(path: string, contents: string): Promise<void> {
  const staged = `${path}.${randomUUID()}.tmp`
  try {
    await writeFile(staged, contents, { encoding: 'utf8', flag: 'wx', mode: 0o600 })
    await renameFileWithWindowsRetryAsync(staged, path)
  } catch (error) {
    await rm(staged, { force: true })
    throw error
  }
}

async function unseal({ host, sealed }: SealedEntry): Promise<string | null> {
  try {
    const store = getSecretStore()
    const cipher = Buffer.from(sealed, 'base64')
    const plain = store.decryptStringAsync
      ? await store.decryptStringAsync(cipher)
      : store.decryptString(cipher)
    const opened: unknown = JSON.parse(plain)
    return Array.isArray(opened) && opened[0] === host && typeof opened[1] === 'string'
      ? opened[1]
      : null
  } catch {
    return null
  }
}
