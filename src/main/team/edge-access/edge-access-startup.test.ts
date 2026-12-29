// @orca-isolated-worker -- uses the inline environment store and closes its process-wide owner.
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { installFakeAppEnvironment } from '../../../../config/scripts/test-runtime/environment/vitest-host-ports-setup'
import { runtimeEnvironmentsApi } from '../../../preload/api/runtime/runtime-environments-bridge'
import { addEnvironmentFromPairingCode } from '../../../shared/remote-runtime/host-store/runtime-environment-store'
import {
  closeEnvironmentStore,
  useInlineEnvironmentStoreForCli
} from '../../../shared/remote-runtime/host-store/runtime-environment-store-worker-client'
import { encodePairingOffer } from '../../../shared/remote-runtime/pairing/pairing'
import {
  startEdgeAccessGate,
  TEAM_ENDPOINT,
  type EdgeAccessGate
} from '../../../shared/team/edge-access-gate.test-support'
import { setAppEdgeAccessEntries } from '../../../shared/team/edge-access-headers'
import { registerRuntimeEnvironmentHandlers } from '../../ipc/runtime-environments/runtime-environments'
import type { Store } from '../../persistence/loading-store/store'
import { invalidateRuntimeEnvironmentTransport } from '../../runtime/environments/saved-runtime-environments'
import { EdgeAccessStore } from './edge-access-store'

type Handler = (event: object, ...args: unknown[]) => unknown

// What the window's bridge asks reaches the handlers of the main process, by channel name alone.
const { handlers, userData } = vi.hoisted(() => ({
  handlers: new Map<string, Handler>(),
  userData: { path: '' }
}))
vi.mock('electron', () => ({
  BrowserWindow: { getAllWindows: () => [] },
  app: { getPath: () => userData.path },
  ipcMain: {
    handle: (channel: string, handler: Handler) => {
      handlers.set(channel, handler)
    },
    on: () => {},
    removeHandler: (channel: string) => {
      handlers.delete(channel)
    },
    removeAllListeners: () => {}
  },
  ipcRenderer: {
    invoke: async (channel: string, ...args: unknown[]) => {
      const handler = handlers.get(channel)
      if (!handler) {
        throw new Error(`No handler registered for '${channel}'`)
      }
      return handler({}, ...args)
    }
  }
}))

const TOKEN = { clientId: 'made-up.access', clientSecret: 'made-up-secret' }
const folder = mkdtempSync(join(tmpdir(), 'edge-access-startup-'))
userData.path = folder
const settings = { activeRuntimeEnvironmentId: null }
// oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: start-up reads only these.
const store = {
  getSettings: () => settings,
  updateSettings: () => settings,
  getSshTargets: () => [],
  parts: { pairedPortForwards: { getPairedPortForwards: () => [] } }
} as unknown as Store

let gate: EdgeAccessGate
let environmentId: string

const useFolder = (): void => installFakeAppEnvironment({ getPath: () => folder })
beforeEach(useFolder)

beforeAll(async () => {
  useFolder()
  useInlineEnvironmentStoreForCli()
  gate = await startEdgeAccessGate()
  const saved = await addEnvironmentFromPairingCode(folder, {
    name: 'Team',
    pairingCode: encodePairingOffer({
      v: 2,
      endpoint: TEAM_ENDPOINT,
      publicKeyB64: Buffer.alloc(32, 3).toString('base64'),
      deviceToken: 'made-up-device',
      scope: 'runtime'
    })
  })
  environmentId = saved.id
})

afterAll(async () => {
  await invalidateRuntimeEnvironmentTransport(environmentId)
  await gate.close()
  await closeEnvironmentStore()
  rmSync(folder, { recursive: true, force: true })
})

it('after a restart the first connection to a saved server already brings its token', async () => {
  await EdgeAccessStore.in(folder).save({ endpoint: TEAM_ENDPOINT, ...TOKEN })
  setAppEdgeAccessEntries([])

  await registerRuntimeEnvironmentHandlers(store, () => null)

  await vi.waitFor(() => expect(gate.tokens.length).toBeGreaterThan(0), { timeout: 5_000 })
  expect(gate.tokens[0]).toEqual(TOKEN)
})

it('the window can read, replace and remove the token of a server', async () => {
  const { edgeAccess } = runtimeEnvironmentsApi
  const status = { host: 'team.example.com', source: 'app', clientId: 'made-up.access' }
  expect(await edgeAccess.read(TEAM_ENDPOINT)).toEqual(status)
  expect(
    await edgeAccess.save({ endpoint: TEAM_ENDPOINT, ...TOKEN, clientId: 'newer.access' })
  ).toEqual({ ...status, clientId: 'newer.access' })
  expect(await edgeAccess.remove(TEAM_ENDPOINT)).toMatchObject({ source: null })
})
