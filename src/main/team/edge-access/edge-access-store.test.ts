import { mkdtemp, readFile, rm, stat } from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { setSecretStore, type SecretStore } from '../../../shared/secure-storage/secret-store'
import {
  openTeamEdgeWebSocket,
  withTeamEdgeHeaders
} from '../../../shared/team/edge-access-headers'
import { remoteRuntimeConnectFailureMessage } from '../../../shared/remote-runtime/remote-runtime-connect-bound'
import { edgeAccessRefusalIn } from '../../../shared/team/edge-access-refusal'
import { EdgeAccessStore } from './edge-access-store'

const ENDPOINT = 'wss://team.example.com/runtime'
const TOKEN = { endpoint: ENDPOINT, clientId: 'made-up.access', clientSecret: 'made-up-secret' }

function secretStore(gap: string | null = null): SecretStore {
  return {
    isEncryptionAvailable: () => true,
    encryptString: (text) => Buffer.from(Buffer.from(text).map((byte) => byte ^ 0x5a)),
    decryptString: (cipher) => Buffer.from(cipher.map((byte) => byte ^ 0x5a)).toString(),
    describeProtectionGap: () => gap
  }
}

let folder: string
let server: Server | null = null

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'edge-access-'))
  process.env.ORCA_TEAM_EDGE_ACCESS_FILE = join(folder, 'edge-access.json')
  setSecretStore(secretStore())
})

afterEach(async () => {
  server?.close()
  server = null
  delete process.env.ORCA_TEAM_EDGE_ACCESS_FILE
  await rm(folder, { recursive: true, force: true })
})

it('sends a saved token to its own host after a restart, and never writes the secret in the clear', async () => {
  const status = await EdgeAccessStore.in(folder).save(TOKEN)
  expect(JSON.stringify(status)).not.toContain(TOKEN.clientSecret)
  const file = join(folder, 'team-edge-access.json')
  expect(await readFile(file, 'utf8')).not.toContain(TOKEN.clientSecret)
  // Windows has no such mode bits.
  expect(process.platform === 'win32' ? 0 : (await stat(file)).mode & 0o077).toBe(0)

  const restarted = EdgeAccessStore.in(folder)
  await restarted.load()
  expect(withTeamEdgeHeaders(ENDPOINT).headers).toEqual({
    'CF-Access-Client-Id': TOKEN.clientId,
    'CF-Access-Client-Secret': TOKEN.clientSecret
  })
  expect(withTeamEdgeHeaders('wss://other.example.com').headers).toBeUndefined()

  await restarted.remove(ENDPOINT)
  expect(withTeamEdgeHeaders(ENDPOINT).headers).toBeUndefined()
})

it('refuses to save when this computer cannot encrypt', async () => {
  setSecretStore(secretStore('No keyring.'))
  await expect(EdgeAccessStore.in(folder).save(TOKEN)).rejects.toThrow('No keyring.')
  expect(withTeamEdgeHeaders(ENDPOINT).headers).toBeUndefined()
})

it('says that Cloudflare refused, but keeps the plain message for a server that is just broken', async () => {
  let answer = { status: 302, headers: { location: 'https://team.cloudflareaccess.com/login' } }
  server = createServer().on('upgrade', (_request, socket) => {
    const headers = Object.entries(answer.headers).map(([name, value]) => `${name}: ${value}\r\n`)
    socket.end(`HTTP/1.1 ${answer.status} Refused\r\n${headers.join('')}\r\n`)
  })
  await new Promise<void>((resolve) => server?.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  const endpoint = `ws://127.0.0.1:${typeof address === 'object' ? address?.port : 0}`
  const failure = (): Promise<string> =>
    new Promise((resolve) => {
      openTeamEdgeWebSocket(endpoint).on('error', (error) =>
        resolve(remoteRuntimeConnectFailureMessage(error, endpoint))
      )
    })
  expect(edgeAccessRefusalIn(await failure())).toBe('missing')
  answer = { status: 502, headers: { location: '' } }
  expect(edgeAccessRefusalIn(await failure())).toBeNull()
})
