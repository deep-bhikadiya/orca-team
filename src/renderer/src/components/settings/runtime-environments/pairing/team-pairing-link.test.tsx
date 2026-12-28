// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { useAppStore } from '@/store'
import { createFallbackProxy, getFallbackResult } from '@/web/preload-api/web-fallback-api'
import { getDefaultSettings } from '../../../../../../shared/orca-profiles/constants'
import type { PairingLinkAccount } from '../../../../../../shared/team/pairing-link-account'
import { RuntimeEnvironmentsPane } from '../catalog/RuntimeEnvironmentsPane'
import { RuntimeServersPageProvider } from '../runtime-servers-page-context'
import { openPairingLink } from './team-pairing-link'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  useAppStore.setState(useAppStore.getInitialState(), true)
})

const linkTo = (endpoint: string): string =>
  `orca://pair?code=${btoa(
    JSON.stringify({
      v: 2,
      endpoint,
      deviceToken: 'made-up-device-token',
      publicKeyB64: btoa('0123456789abcdef0123456789abcdef'),
      scope: 'runtime'
    })
  ).replace(/=+$/, '')}`

it('saves an opened link only after a click, and only for an account that the person says is theirs', async () => {
  // It loads on first use, and could still be running when the test and its window.api are gone.
  useAppStore.setState({ refreshRemoteServerUpdates: async () => undefined })
  const attempts: unknown[] = []
  const answers: PairingLinkAccount[] = [
    { ok: false, kind: 'connection-interrupted', message: 'No answer.' },
    { ok: true, email: 'mia@example.com' },
    { ok: true, email: 'mia@example.com' }
  ]
  vi.stubGlobal(
    'api',
    createFallbackProxy([], (path, args) => {
      if (path.join('.') === 'runtimeEnvironments.verifyAndAddFromPairingCode') {
        attempts.push(args[0])
        return Promise.resolve({ ok: false, kind: 'access-link-invalid', message: 'Used.' })
      }
      if (path.join('.') === 'runtimeEnvironments.linkAccount') {
        return Promise.resolve(answers.shift())
      }
      return getFallbackResult(path, args)
    })
  )
  render(
    <TooltipProvider>
      <RuntimeServersPageProvider>
        <RuntimeEnvironmentsPane
          settings={getDefaultSettings('/srv')}
          setActiveRuntimeEnvironmentPreference={async () => true}
        />
      </RuntimeServersPageProvider>
    </TooltipProvider>
  )

  // The form would lie behind the first-run guide and block it, so it waits for the guide to close.
  act(() => useAppStore.setState({ contextualToursOnboardingVisible: true }))
  act(() => openPairingLink(linkTo('ws://127.0.0.1:6768')))
  expect(screen.queryByRole('dialog')).toBeNull()
  act(() => useAppStore.setState({ contextualToursOnboardingVisible: false }))

  // A link to this computer needs the tunnel box, and ticking it must not count for the next link.
  fireEvent.click(await screen.findByRole('checkbox'))
  act(() => openPairingLink(linkTo('ws://localhost:7000')))
  expect(await screen.findByText('localhost:7000')).not.toBeNull()
  expect(screen.getByRole('checkbox').getAttribute('aria-checked')).toBe('false')

  act(() => openPairingLink(linkTo('wss://team.example.com/runtime')))
  expect(await screen.findByText('team.example.com')).not.toBeNull()
  // Enter, still being typed as the form appears, must not add the server.
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Cancel' }))

  // Without an answer nobody knows whose account it is.
  fireEvent.click(screen.getByRole('button', { name: 'Add server' }))
  await screen.findByText('Connection interrupted')

  const askWhose = async (): Promise<HTMLElement> => {
    fireEvent.click(await screen.findByRole('button', { name: 'Add server' }))
    return screen.findByRole('dialog', { name: 'Sign in as mia@example.com?' })
  }
  fireEvent.click(within(await askWhose()).getByRole('button', { name: 'Cancel' }))
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Add server' })).toHaveProperty('disabled', false)
  )
  expect(attempts).toEqual([])

  fireEvent.click(within(await askWhose()).getByRole('button', { name: 'Sign in' }))
  await waitFor(() =>
    expect(attempts).toEqual([
      {
        name: 'team.example.com',
        pairingCode: linkTo('wss://team.example.com/runtime'),
        allowLoopback: false
      }
    ])
  )
})
