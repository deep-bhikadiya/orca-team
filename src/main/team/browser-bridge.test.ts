import { expect, it } from 'vitest'
import { isManagedDesktopBrowserBridgeHostEnv } from '../runtime/desktop-browser-bridge/desktop-browser-bridge-host-state'

it("a team server that a desktop app installed over SSH never sends agents' browser commands back to that app", () => {
  const env = { ORCA_ORCAD_MANAGED_ACTIVATION_ROOT: '/srv/orca' }
  expect(isManagedDesktopBrowserBridgeHostEnv(env)).toBe(true)
  expect(isManagedDesktopBrowserBridgeHostEnv({ ...env, ORCA_TEAM_MODE: '1' })).toBe(false)
})
