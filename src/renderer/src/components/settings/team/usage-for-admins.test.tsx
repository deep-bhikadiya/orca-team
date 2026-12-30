// @vitest-environment happy-dom
// Stats & Usage in Orca's real Settings, connected to the made-up team server of team-server.test-support.ts.
import { act, screen } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import type { TeamRole } from '#shared/team/team-records'
import { useAppStore } from '@/store'
import { isRefused, startServer, type App, type ServerCall } from './team-server.test-support'
import { openPage } from './team-settings-walk.test-support'
import { openSettings, quitApp } from './team-settings.test-support'

const NOTE = 'Only team admins can see usage by project and session.'

async function openUsage(app: App, role: TeamRole): Promise<ServerCall[]> {
  const calls = startServer(app, role)
  await openSettings(app)
  await openPage('Stats & Usage')
  return calls.filter(({ method }) => method === 'usage.call')
}

afterEach(quitApp)

// Opens all of Settings, which a busy machine takes long to load.
it.each(['desktop', 'browser'] as const)(
  'tells a member in the %s why there is no usage, and asks the server for none',
  async (app) => {
    const asked = await openUsage(app, 'member')
    expect(screen.queryByText(NOTE)).not.toBeNull()
    expect(screen.queryByTestId('usage-provider-select')).toBeNull()
    expect(screen.queryByText(/Enable and Refresh/)).toBeNull()
    expect(asked.filter(isRefused)).toEqual([])
  },
  120_000
)

// Opens all of Settings, which a busy machine takes long to load.
it('shows an admin the usage', async () => {
  const asked = await openUsage('desktop', 'admin')
  expect(screen.queryByText(NOTE)).toBeNull()
  expect(screen.queryByTestId('usage-provider-select')).not.toBeNull()
  expect(screen.queryByText(/Enable and Refresh/)).not.toBeNull()
  expect(asked.length).toBeGreaterThan(0)
}, 120_000)

// Opens all of Settings, which a busy machine takes long to load.
it("leaves a member in a browser the credits of the server's Grok sign-in", async () => {
  await openUsage('browser', 'member')
  expect(screen.queryByTestId('grok-usage-pane')).toBeNull()
  act(() =>
    useAppStore.setState(({ rateLimits }) => ({
      rateLimits: { ...rateLimits, grokAuthConfigured: true }
    }))
  )
  expect(screen.queryByTestId('grok-usage-pane')).not.toBeNull()
}, 120_000)
