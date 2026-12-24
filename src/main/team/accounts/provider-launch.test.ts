import { afterEach, expect, it, vi } from 'vitest'
import { providerLaunchForPerson } from './provider-launch'

afterEach(() => vi.unstubAllEnvs())

it("starts a check in the person's home when its folder is in the server's own data", () => {
  vi.stubEnv('ORCA_USER_DATA_PATH', '/data/profile')
  const started = (cwd: string) =>
    providerLaunchForPerson(
      { command: 'claude', args: [], cwd, env: { ORCA_TEAM_ACCOUNT: '20002' } },
      {}
    ).cwd
  expect(started('/data/profile/mcp-servers')).toBe('/home/orca/people/20002/home')
  expect(started('/workspaces/app')).toBe('/workspaces/app')
})
