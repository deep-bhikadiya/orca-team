// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { useAppStore } from '@/store'
import { createFallbackProxy, getFallbackResult } from '@/web/preload-api/web-fallback-api'
import { getDefaultSettings } from '../../../../shared/orca-profiles/constants'
import { RuntimeEnvironmentsPane } from '../settings/runtime-environments/catalog/RuntimeEnvironmentsPane'
import { RuntimeServersPageProvider } from '../settings/runtime-environments/runtime-servers-page-context'
import { AddRemoteHostDialog } from '../sidebar/host-admission/ssh/AddRemoteHostDialogSurface'
import { RuntimeRepairDialog } from './RuntimeRepairDialog'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  useAppStore.setState(useAppStore.getInitialState(), true)
})

const ENDPOINT = 'wss://team.example.com/runtime'
const ACCESS_LINK = `orca://pair?code=${btoa(
  JSON.stringify({
    v: 2,
    endpoint: ENDPOINT,
    deviceToken: 'made-up-device-token',
    publicKeyB64: btoa('0123456789abcdef0123456789abcdef'),
    scope: 'runtime'
  })
).replace(/=+$/, '')}`

/** The desktop app's bridge. Cloudflare refuses each attempt until a token is saved; after that the
 *  server itself answers that the link is used up. Returns what was attempted and saved, in order. */
function openWindowBehindCloudflare(): unknown[] {
  const events: unknown[] = []
  let hasToken = false
  const attempt = async (): Promise<unknown> => {
    events.push('attempt')
    return hasToken
      ? { ok: false, kind: 'access-link-invalid', message: 'The link was used already.' }
      : {
          ok: false,
          kind: 'host-unreachable',
          message:
            'Cloudflare Access protects this server, and Orca has no access token for it. (HTTP 302)'
        }
  }
  const bridge: Record<string, (argument: unknown) => Promise<unknown>> = {
    'runtimeEnvironments.verifyAndAddFromPairingCode': attempt,
    'runtimeEnvironments.repairFromPairingCode': attempt,
    'runtimeEnvironments.edgeAccess.read': async () => ({
      host: 'team.example.com',
      source: null,
      clientId: null
    }),
    'runtimeEnvironments.edgeAccess.save': async (token) => {
      events.push(token)
      hasToken = true
      return { host: 'team.example.com', source: 'app', clientId: 'mia.access' }
    }
  }
  vi.stubGlobal(
    'api',
    createFallbackProxy(
      [],
      (path, args) => bridge[path.join('.')]?.(args[0]) ?? getFallbackResult(path, args)
    )
  )
  return events
}

/** Every form that takes an access link to a server. */
const FORMS = {
  'Add server in Settings': {
    form: (
      <RuntimeServersPageProvider>
        <RuntimeEnvironmentsPane
          settings={getDefaultSettings('/srv')}
          setActiveRuntimeEnvironmentPreference={async () => true}
          addServerIntentSignal={1}
        />
      </RuntimeServersPageProvider>
    ),
    submit: 'Add server',
    opensByItself: false
  },
  'Re-pair a server': {
    form: (
      <RuntimeRepairDialog open onOpenChange={() => {}} environmentId="team" name="Team server" />
    ),
    submit: 'Re-pair',
    opensByItself: false
  },
  'Add remote server in the sidebar': {
    form: <AddRemoteHostDialog mode="server" onOpenChange={() => {}} />,
    submit: 'Save',
    opensByItself: true
  }
}

it.each(Object.entries(FORMS))(
  'when Cloudflare Access refuses the server, its token can be entered right there and Orca tries again: %s',
  async (_name, { form, submit, opensByItself }) => {
    const events = openWindowBehindCloudflare()
    render(<TooltipProvider>{form}</TooltipProvider>)
    const nameField = screen.queryByLabelText('Name in Orca')
    if (nameField) {
      fireEvent.change(nameField, { target: { value: 'Team server' } })
    }
    fireEvent.change(await screen.findByLabelText('Access link'), {
      target: { value: ACCESS_LINK }
    })
    fireEvent.click(screen.getByRole('button', { name: submit }))
    if (!opensByItself) {
      fireEvent.click(await screen.findByRole('button', { name: 'Enter token' }))
    }

    fireEvent.change(await screen.findByLabelText('Client ID'), { target: { value: 'mia.access' } })
    fireEvent.change(screen.getByLabelText('Client Secret'), { target: { value: 'made-up' } })
    const tokenDialog = screen.getByRole('dialog', { name: 'Cloudflare Access token' })
    fireEvent.click(within(tokenDialog).getByRole('button', { name: 'Save' }))

    await waitFor(() =>
      expect(events).toEqual([
        'attempt',
        { endpoint: ENDPOINT, clientId: 'mia.access', clientSecret: 'made-up' },
        'attempt'
      ])
    )
    // The second answer is not Cloudflare's, so there is no token to enter.
    await waitFor(() =>
      expect(screen.getByRole('button', { name: submit })).toHaveProperty('disabled', false)
    )
    expect(screen.queryByRole('button', { name: 'Enter token' })).toBeNull()
    expect(screen.queryByLabelText('Client ID')).toBeNull()
  }
)
