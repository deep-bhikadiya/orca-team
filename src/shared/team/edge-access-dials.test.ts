// @orca-isolated-worker -- uses the inline environment store and closes its process-wide owner.
import { execFileSync } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import nacl from 'tweetnacl'
import { afterAll, afterEach, beforeEach, expect, it } from 'vitest'
import { verifyAndAddRuntimeEnvironmentFromPairingCode } from '../../main/ipc/runtime-environments/pairing/runtime-environment-pairing-verification'
import { RemoteRuntimeSharedControlConnection } from '../remote-runtime/control/remote-runtime-shared-control-connection'
import { listEnvironments } from '../remote-runtime/host-store/runtime-environment-store'
import {
  closeEnvironmentStore,
  useInlineEnvironmentStoreForCli
} from '../remote-runtime/host-store/runtime-environment-store-worker-client'
import type { PairedRuntimeConnection } from '../remote-runtime/pairing/paired-runtime-connection'
import { encodePairingOffer } from '../remote-runtime/pairing/pairing'
import { openRemoteRuntimePassthroughSocket } from '../remote-runtime/remote-runtime-passthrough-socket'
import { withRemoteRuntimeConnectionHint } from '../remote-runtime/remote-runtime-connection-hint'
import { sendRemoteRuntimeRequestOnOwnSocket } from '../remote-runtime/requests/remote-runtime-request-own-socket'
import { subscribeRemoteRuntimeTransport } from '../remote-runtime/requests/remote-runtime-subscription-transport'
import { removeTempDirs } from '../testing/remove-temp-dirs.test-support'
import {
  startEdgeAccessGate,
  TEAM_ENDPOINT,
  type EdgeAccessGate
} from './edge-access-gate.test-support'
import { setAppEdgeAccessEntries } from './edge-access-headers'
import { edgeAccessRefusalIn } from './edge-access-refusal'

const HOST_KEY = Buffer.from(nacl.box.keyPair().publicKey).toString('base64')
const TIMEOUT_MS = 5_000

let gate: EdgeAccessGate
const tempDirs: string[] = []

beforeEach(async () => {
  gate = await startEdgeAccessGate()
})

afterEach(async () => {
  setAppEdgeAccessEntries([])
  await gate.close()
  await removeTempDirs(tempDirs.splice(0))
})

afterAll(async () => {
  await closeEnvironmentStore()
})

const ignored = (): void => {}

it.each<[string, (connection: PairedRuntimeConnection) => Promise<unknown>]>([
  [
    'a single call',
    (connection) => sendRemoteRuntimeRequestOnOwnSocket(connection, 'status.get', null, TIMEOUT_MS)
  ],
  [
    'the connection that carries the calls of the app',
    async (connection) => {
      const shared = new RemoteRuntimeSharedControlConnection(connection)
      try {
        return await shared.request('status.get', null, TIMEOUT_MS)
      } finally {
        shared.close()
      }
    }
  ],
  [
    'live updates',
    (connection) =>
      subscribeRemoteRuntimeTransport(connection, 'terminal.subscribe', null, TIMEOUT_MS, {
        onResponse: ignored,
        onError: ignored
      })
  ],
  [
    'the raw connection of a window',
    (connection) =>
      openRemoteRuntimePassthroughSocket(
        connection,
        [],
        { onText: ignored, onBinary: ignored, onClose: ignored },
        { timeoutMs: TIMEOUT_MS }
      )
  ]
])('%s brings the saved token, and says when Cloudflare Access wants one', async (_name, dial) => {
  const connection: PairedRuntimeConnection = {
    endpoint: TEAM_ENDPOINT,
    hostPublicKeyB64: HOST_KEY,
    credential: { kind: 'token', deviceToken: 'made-up-token' }
  }
  const failure = (): Promise<string> =>
    dial(connection).then(
      () => '',
      (error: unknown) => (error instanceof Error ? error.message : '')
    )

  const refused = await failure()
  expect(gate.tokens[0]).toBeNull()
  expect(edgeAccessRefusalIn(refused)).toBe('missing')
  // Cloudflare answered, so advice about the network would send the person the wrong way.
  expect(withRemoteRuntimeConnectionHint(refused, TEAM_ENDPOINT)).toBe(refused)

  const token = { clientId: 'made-up.access', clientSecret: 'made-up-secret' }
  setAppEdgeAccessEntries([{ host: 'team.example.com', ...token }])
  expect(edgeAccessRefusalIn(await failure())).toBeNull()
  expect(gate.tokens.at(-1)).toEqual(token)
})

it('adding a server behind Cloudflare Access asks for the token and saves nothing', async () => {
  useInlineEnvironmentStoreForCli()
  const folder = mkdtempSync(join(tmpdir(), 'edge-access-dials-'))
  tempDirs.push(folder)
  const result = await verifyAndAddRuntimeEnvironmentFromPairingCode(folder, {
    name: 'Team',
    pairingCode: encodePairingOffer({
      v: 2,
      endpoint: TEAM_ENDPOINT,
      publicKeyB64: HOST_KEY,
      deviceToken: 'made-up-token',
      scope: 'runtime'
    })
  })
  expect(result).toMatchObject({ ok: false, kind: 'host-unreachable' })
  expect(edgeAccessRefusalIn(result.ok ? null : result.message)).toBe('missing')
  expect(await listEnvironments(folder)).toEqual([])
})

// Written by hand on purpose: a new file here means that Orca opens a new kind of connection. If it goes
// to an Orca server, it must use openTeamEdgeWebSocket, or it can't pass Cloudflare Access.
const NOT_TO_AN_ORCA_SERVER = [
  'src/main/browser/identity/wire-probes/browser-session-ua-cdp-collector.ts', // a browser on this computer
  'src/main/connector-cloud/connector-wake-socket.ts', // Orca's connector cloud
  'src/main/emulator/emulator-gesture-sender.ts', // a phone emulator on this computer
  'src/main/lark/lark-ws-client.ts', // Lark
  'src/main/orcad/browser-providers/chromium/external-chromium-page-cdp.ts', // a browser on this computer
  'src/shared/network/websocket/env-proxy-websocket-agent.ts', // Orca's relay
  'src/shared/team/edge-access-headers.ts' // openTeamEdgeWebSocket itself
]

it(
  'every connection that Orca opens itself has a decision about Cloudflare Access',
  () => {
    const found = execFileSync(
      'git',
      [
        'grep',
        '--untracked',
        '-lE',
        'new +[A-Za-z.]*WebSocket *\\(',
        '--',
        'src',
        ':!src/renderer'
      ],
      { cwd: join(import.meta.dirname, '../../..'), encoding: 'utf8' }
    )
      .trim()
      .split('\n')
      .filter((file) => !/[.-]test[.-]|\/testing\//.test(file))
    expect(found.toSorted()).toEqual(NOT_TO_AN_ORCA_SERVER)
  },
  /* Git reads every source file. */ 60_000
)
