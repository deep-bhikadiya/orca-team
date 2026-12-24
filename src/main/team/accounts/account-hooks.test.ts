// Two small places in upstream's code that separate accounts depend on.
import { mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ToolRelayFronts } from '../../bots/tool-relay/bot-tool-relay-fronts'
import type { DaemonClient } from '../../daemon/transport/client/daemon-client'
import { assemblePtySpawnLaunchOptions } from '../../ipc/pty/spawn/spawn-options-assembly'
import { installProviderRelayRoute } from '../../provider-relay/provider-relay-route'

const platform = process.platform
let base: string

beforeEach(() => {
  base = realpathSync(mkdtempSync(join(tmpdir(), 'orca-account-hooks-')))
  vi.stubEnv('ORCA_TEAM_ACCOUNTS', '1')
  vi.stubEnv('ORCA_USER_DATA_PATH', base)
  Object.defineProperty(process, 'platform', { value: 'linux' })
})
afterEach(() => {
  installProviderRelayRoute(null)
  Object.defineProperty(process, 'platform', { value: platform })
  vi.unstubAllEnvs()
  rmSync(base, { recursive: true, force: true })
})

it("keeps a chat's tools away from the terminal service, which can't change accounts", async () => {
  const raw = {
    getDaemonIdentity: () => ({
      toolRelayFront: true,
      providerRelay: true,
      providerRelayKeep: true
    }),
    ensureConnectedWithin: async () => {},
    onEvent: () => () => {},
    onDisconnected: () => () => {},
    connectedListeners: { add: () => () => {} },
    request: async () => ({ port: 4001, daemonInstance: 'start-1', kept: [] })
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: ToolRelayFronts reads only these members.
  const client = raw as unknown as DaemonClient
  installProviderRelayRoute({
    current: async () => client,
    all: async () => [client],
    appVersion: 'test',
    idleStopMs: () => null
  })
  const front = () =>
    new ToolRelayFronts(
      () => {},
      () => {},
      () => {}
    ).current({ chatKey: 'chat', cwd: base })
  expect(await front()).toBeNull()
  // Without separate accounts the same service does serve them.
  vi.stubEnv('ORCA_TEAM_ACCOUNTS', '')
  expect(await front()).toMatchObject({ origin: 'http://127.0.0.1:4001' })
})

it("gives Claude in a terminal the copy of Orca's plugin that everyone can read", async () => {
  const { spawnOptions } = await assemblePtySpawnLaunchOptions({
    args: { cols: 80, rows: 24, launchAgent: 'claude' },
    env: { ORCA_CLAUDE_AGENT_VIEW_PLUGIN_DIR: join(base, 'claude-agent-view', 'plugin') },
    envToDelete: [],
    launchCommand: 'claude',
    cwd: undefined,
    isDaemonHostSpawn: true,
    preAdoptedStablePane: false,
    isNewSession: true,
    codexRuntime: 'host',
    expectedWslDistro: null,
    requestedAgentTeamsPath: undefined,
    selectedCodexHomePath: null,
    shellOverride: undefined,
    paneKey: null,
    sessionId: undefined,
    spawnIntent: undefined,
    store: undefined,
    claudeAuth: null
  })
  expect(spawnOptions.command).toContain(
    "--plugin-dir '/home/orca/people/.tools/claude-agent-view/plugin'"
  )
})
