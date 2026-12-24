// Orca's real Settings page, connected to the made-up team server of team-server.test-support.ts.
import { act, cleanup, render } from '@testing-library/react'
import { vi } from 'vitest'
import { isWebClientLocation } from '@/app-shell/platform/web-client-location'
import { ConfirmationDialogProvider } from '@/components/dismiss/confirmation/confirmation-dialog'
import { TooltipProvider } from '@/components/ui/tooltip'
import { publishBots, setBotHostListing } from '@/lib/bot-catalog-snapshot'
import { connectedRuntimeStatus } from '@/runtime/rpc/testing/paired-runtime-environment-test-fixture'
import { useAppStore } from '@/store'
import type { SettingsNavTarget } from '../navigation/settings-navigation-types'
import Settings from '../Settings'
import { APP_SETTINGS } from './team-server-answers.test-support'
import {
  callCount,
  SERVER,
  status,
  stopServer,
  TEAM_HOST,
  type App
} from './team-server.test-support'

// A terminal draws its sample on a canvas, which happy-dom has none of.
vi.mock('../terminal/appearance/TerminalSettingsPreview', () => ({
  TerminalSettingsPreview: () => null
}))

const firstState = useAppStore.getInitialState()

/** Leaves nothing of the app or its server behind. */
export function quitApp(): void {
  cleanup()
  stopServer()
  publishBots([], { threadReplies: true, webhooks: undefined }, 'runtime:team')
  setBotHostListing({ hosts: [], updateNeeded: [] })
  useAppStore.getState().forgetAgentCliUpdateHosts(['team', ''])
  useAppStore.setState(firstState, true)
}

/** For what loads its code on first use, such as a dialog: only looking for it tells when it is there. */
export const SLOWLY = { timeout: 10_000 }

const tick = (): Promise<void> =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0))
  })

/** Lets what a press started finish: until the app has asked the server nothing new for a while. */
export async function settle(rounds = 2): Promise<void> {
  for (let quiet = 0, seen = callCount(); quiet < rounds; quiet++) {
    await tick()
    if (callCount() !== seen) {
      quiet = 0
      seen = callCount()
    }
  }
}

const isLoading = (): boolean => document.body.textContent?.includes('Loading settings') === true

export async function settlePage(): Promise<void> {
  await settle()
  await vi.waitFor(
    async () => {
      await tick()
      if (isLoading()) {
        throw new Error('The page is still loading.')
      }
    },
    // The first page brings all of Settings with it, which a busy machine takes long to load.
    { timeout: 90_000, interval: 10 }
  )
  // Pages load their code on first use.
  await vi.dynamicImportSettled()
  await settle(10)
}

/** What every part of the app knows once it is connected to the team server. */
export function connectApp(app: App): void {
  const connection = { ...connectedRuntimeStatus('team', 0), status: status().result }
  setBotHostListing({
    hosts: [
      { hostId: 'local', state: 'live' },
      ...(app === 'desktop' ? [{ hostId: 'runtime:team', state: 'live' } as const] : [])
    ],
    updateNeeded: []
  })
  useAppStore.setState({
    settings: APP_SETTINGS,
    fetchSettings: async () => {},
    fetchKeybindings: async () => {},
    refreshModelStates: async () => {},
    repos: [
      {
        id: 'website',
        path: '/srv/website',
        displayName: 'Website',
        badgeColor: '#888888',
        addedAt: 1,
        kind: 'git',
        ...(app === 'desktop' ? { executionHostId: 'runtime:team' } : {})
      }
    ],
    runtimeEnvironments: [SERVER],
    runtimeEnvironmentCatalogHydrated: true,
    runtimeStatusByEnvironmentId: new Map([['team', connection]])
  })
}

/** Goes to a page as a link in the app does, on the team server's settings. */
export async function goTo(pane: SettingsNavTarget): Promise<void> {
  await act(async () => {
    useAppStore.getState().openSettingsTarget({
      pane,
      repoId: null,
      ...(isWebClientLocation() ? {} : { hostScope: TEAM_HOST })
    })
  })
  await settlePage()
}

/** Opens Settings where a person picked the team server. */
export async function openSettings(app: App, pane: SettingsNavTarget = 'general'): Promise<void> {
  connectApp(app)
  render(
    <ConfirmationDialogProvider>
      <TooltipProvider>
        <Settings />
      </TooltipProvider>
    </ConfirmationDialogProvider>
  )
  await goTo(pane)
}
