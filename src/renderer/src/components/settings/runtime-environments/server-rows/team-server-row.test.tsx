// @vitest-environment happy-dom
// A team server can sit behind Cloudflare Access, and it can suspend a person. Its row in Settings must say so, and
// take the access token: general advice about networks and pairing leads nowhere there.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { publicRuntimeEnvironment } from '@/runtime/rpc/testing/paired-runtime-environment-test-fixture'
import { useAppStore } from '@/store'
import type { EdgeAccessApi, EdgeAccessSave } from '../../../../../../shared/team/edge-access-api'
import {
  edgeAccessRefusalText,
  noteEdgeAccessAnswer,
  type EdgeAccessRefusal
} from '../../../../../../shared/team/edge-access-refusal'
import type { TeamAccessEnded } from '../../../../../../shared/team/team-access'
import { createRuntimeEnvironmentsApi } from '@/web/preload-api/runtime/web-runtime-environments-api'
import { withFallback } from '@/web/preload-api/web-fallback-api'
import type { RuntimeHostDetails } from '../catalog/runtime-environment-host-details'
import { RuntimeServersPageProvider } from '../runtime-servers-page-context'
import { RuntimeServerList } from './runtime-server-list'

const SECURE = 'wss://team.example.com'
const firstState = useAppStore.getInitialState()
const saved: EdgeAccessSave[] = []
const connected: string[] = []

/** The desktop app keeps the tokens; a browser has no such store. */
const tokens: EdgeAccessApi = {
  read: async () => ({ host: 'team.example.com', source: null, clientId: null }),
  save: async (token) => {
    saved.push(token)
    return { host: 'team.example.com', source: 'app', clientId: token.clientId }
  },
  remove: async () => ({ host: 'team.example.com', source: null, clientId: null })
}

const refusalText = (refusal: EdgeAccessRefusal): string | null => {
  noteEdgeAccessAnswer(SECURE, refusal)
  return edgeAccessRefusalText(new Error('Unexpected server response: 302'), SECURE)
}

const details = (error: string | null): RuntimeHostDetails => ({
  status: error ? 'error' : 'ready',
  runtimeStatus: null,
  compatibility: error ? null : { kind: 'ok', clientProtocolVersion: 1, serverProtocolVersion: 1 },
  error
})

function showServer({
  endpoint = SECURE,
  error = null,
  browser = false
}: {
  endpoint?: string
  error?: string | null
  browser?: boolean
}): void {
  vi.stubGlobal(
    'api',
    browser
      ? withFallback({ runtimeEnvironments: createRuntimeEnvironmentsApi() }, [])
      : { runtimeEnvironments: { edgeAccess: tokens } }
  )
  const server = publicRuntimeEnvironment({
    id: 'team',
    name: 'Team server',
    endpoints: [{ id: 'ws-1', kind: 'websocket', label: 'Web', endpoint }]
  })
  const nothing = (): void => {}
  render(
    <TooltipProvider>
      <RuntimeServersPageProvider>
        <RuntimeServerList
          environments={[server]}
          detailsByEnvironmentId={{ team: details(error) }}
          activeRuntimeEnvironmentId={null}
          remoteServerUpdates={new Map()}
          remoteServerUpdatesRunning={false}
          connectingIds={new Set()}
          switchingValue={null}
          disconnectingId={null}
          removingId={null}
          isBusy={false}
          managedCatalog={{
            api: undefined,
            targets: [],
            emptyTargets: [],
            pending: [],
            loadFailed: false,
            resumingId: null,
            reload: async () => {},
            resume: async () => {}
          }}
          onConnect={({ id }) => connected.push(id)}
          onDisconnect={nothing}
          onRemove={nothing}
          onMakeDefault={nothing}
          onCheckForUpdates={nothing}
          onRecheck={nothing}
          rechecking={false}
          onChanged={nothing}
        />
      </RuntimeServersPageProvider>
    </TooltipProvider>
  )
}

const button = (name: string | RegExp): HTMLElement => screen.getByRole('button', { name })
const type = (label: string, value: string): boolean =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } })

async function saveToken(): Promise<void> {
  type('Client ID', 'orca.access')
  type('Client Secret', 'secret')
  await act(async () => {
    fireEvent.click(button('Save'))
  })
  expect(saved).toEqual([{ endpoint: SECURE, clientId: 'orca.access', clientSecret: 'secret' }])
  expect(connected).toEqual(['team'])
}

afterEach(() => {
  cleanup()
  noteEdgeAccessAnswer(SECURE, null)
  saved.length = 0
  connected.length = 0
  useAppStore.setState(firstState, true)
  vi.unstubAllGlobals()
})

it.each([
  { refusal: 'missing', says: 'Cloudflare Access token missing' },
  { refusal: 'wrong', says: 'Cloudflare Access token refused' }
] as const)(
  'a server that Cloudflare refuses ($refusal token) takes the token in its row',
  async ({ refusal, says }) => {
    showServer({ error: refusalText(refusal) })
    expect(screen.getByText(says)).toBeTruthy()
    fireEvent.click(button(/details/i))
    expect(screen.queryByText(/Check that Orca is running on the server/)).toBeNull()
    fireEvent.click(button('Enter token'))
    await saveToken()
  }
)

it('other connection errors still get advice about the network', () => {
  showServer({ error: 'connect ECONNREFUSED' })
  fireEvent.click(button(/details/i))
  expect(screen.getByText(/Check that Orca is running on the server/)).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Enter token' })).toBeNull()
})

const openMenu = (): void => {
  fireEvent.keyDown(document.querySelector('[aria-haspopup="menu"]') ?? document, { key: 'Enter' })
}
const menuItem = (): HTMLElement | null =>
  screen.queryByRole('menuitem', { name: /Cloudflare Access/ })

it('the menu of a server takes a Cloudflare Access token before anything refuses it', async () => {
  showServer({})
  openMenu()
  const item = menuItem()
  if (item) {
    fireEvent.click(item)
  }
  await saveToken()
})

it.each([
  { where: 'a server without a secure address', shown: { endpoint: 'ws://192.0.2.12:6768' } },
  { where: 'a browser', shown: { browser: true } }
])('$where offers no Cloudflare Access token', ({ shown }) => {
  showServer(shown)
  openMenu()
  expect(screen.getAllByRole('menuitem').length).toBeGreaterThan(0)
  expect(menuItem()).toBeNull()
})

function refuse(teamAccessEnded: TeamAccessEnded): void {
  useAppStore.setState({
    runtimeStatusByEnvironmentId: new Map([
      [
        'team',
        {
          status: null,
          checkedAt: 1,
          snapshot: {
            environmentId: 'team',
            pairingRevision: 1,
            sequence: 1,
            checkedAt: 1,
            status: null,
            verification: 'blocked',
            blockedReason: 'access-revoked',
            transport: 'ready',
            teamAccessEnded
          }
        }
      ]
    ])
  })
}

it('a suspended person reads that, and can connect again once an admin lifts it', () => {
  refuse('suspended')
  showServer({})
  expect(screen.getByText('Suspended')).toBeTruthy()
  expect(
    screen.getByText('Your account on Team server is suspended. Ask a team admin.')
  ).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Re-pair…' })).toBeNull()
  fireEvent.click(button('Connect'))
  expect(connected).toEqual(['team'])
})

it('a removed person is sent for a new invite', () => {
  refuse('removed')
  showServer({})
  expect(
    screen.getByText('Your account on Team server was removed. Ask a team admin for a new invite.')
  ).toBeTruthy()
  expect(button('Re-pair…')).toBeTruthy()
})
