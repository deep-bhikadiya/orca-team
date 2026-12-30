// @vitest-environment happy-dom
import { fireEvent, screen, waitFor } from '@testing-library/react'
import nacl from 'tweetnacl'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { encodePairingOffer } from '../../../../shared/remote-runtime/pairing/pairing'
import { teamAccessEndedMessage } from '../../../../shared/team/team-access'

vi.mock('../../App', () => ({ default: () => <p>Orca is open</p> }))

// The server's half of a connection. Loaded this way because the type checker keeps the halves of Orca apart.
type HostSession = {
  ready: object
  transcriptHashB64: string
  openText: (frame: string) => string | null
  sealText: (text: string) => string
}
const { DesktopMobileE2EEV2Session } = await vi.importActual<{
  DesktopMobileE2EEV2Session: {
    create: (args: {
      hello: unknown
      serverSecretKey: Uint8Array
      expectedContext: { transport: 'direct' }
    }) => HostSession | null
  }
}>('../../../../main/runtime/rpc/mobile/e2ee/mobile-e2ee-v2-desktop-session')

const HOST_KEYS = nacl.box.keyPair()
const OFFER = {
  v: 2,
  endpoint: 'wss://team.example.com/runtime',
  deviceToken: 'made-up-device',
  publicKeyB64: Buffer.from(HOST_KEYS.publicKey).toString('base64'),
  scope: 'runtime'
} as const
const ACCESS_API = '/team/api/access'

/** A team server that lets the browser in and then refuses every call with `refusal`. */
class RefusingServer {
  static readonly CONNECTING = 0
  static readonly OPEN = 1
  static readonly CLOSED = 3
  static refusal = ''
  readyState = RefusingServer.CONNECTING
  binaryType = ''
  onopen: (() => void) | null = null
  onmessage: ((event: { data: string }) => void) | null = null
  private session: HostSession | null = null

  constructor() {
    queueMicrotask(() => {
      this.readyState = RefusingServer.OPEN
      this.onopen?.()
    })
  }

  send(frame: string): void {
    if (!this.session) {
      this.session = DesktopMobileE2EEV2Session.create({
        hello: JSON.parse(frame),
        serverSecretKey: HOST_KEYS.secretKey,
        expectedContext: { transport: 'direct' }
      })
      this.answer(JSON.stringify(this.session?.ready))
      return
    }
    const { session } = this
    const request: { id?: string } = JSON.parse(session.openText(frame) ?? '{}')
    const reply = request.id
      ? { id: request.id, ok: false, error: { code: 'forbidden', message: RefusingServer.refusal } }
      : { type: 'e2ee_authenticated', v: 2, transcriptHashB64: session.transcriptHashB64 }
    this.answer(session.sealText(JSON.stringify(reply)))
  }

  close(): void {
    this.readyState = RefusingServer.CLOSED
  }

  private answer(data: string): void {
    queueMicrotask(() => this.onmessage?.({ data }))
  }
}

const post = vi.fn<(url: string, init: RequestInit) => Promise<Response>>()
const leave = { replace: vi.fn(), assign: vi.fn() }

beforeEach(() => {
  vi.resetModules()
  localStorage.clear()
  history.replaceState(null, '', '/web-index.html')
  document.body.innerHTML = '<div id="root"></div>'
  post.mockReset()
  vi.stubGlobal('fetch', post)
  vi.stubGlobal('WebSocket', RefusingServer)
  for (const way of ['replace', 'assign'] as const) {
    leave[way].mockReset()
    vi.spyOn(window.location, way).mockImplementation(leave[way])
  }
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

/** The browser holds a working connection to the team server. */
async function storeConnection(): Promise<void> {
  const stored = await import('../pairing/web-runtime-environment')
  stored.saveStoredWebRuntimeEnvironment(
    stored.createStoredWebRuntimeEnvironment({ name: 'Team', offer: OFFER })
  )
}

const openOrcaWeb = (): Promise<unknown> => import('../main')
const answerAccess = (access: string): void => {
  post.mockImplementation(async () => Response.json({ access }))
}

it.each([
  ['suspended', 'Your account is suspended', 'replace', '/team/sign-in?signed-out'],
  ['removed', 'Your account was removed', 'replace', '/team/sign-in?signed-out'],
  ['active', 'You were signed out', 'assign', '/team/sign-in?again']
] as const)(
  'someone whose access is "%s" reads "%s" instead of the pairing form, and can go to the sign-in page',
  async (access, title, way, page) => {
    localStorage.setItem('orca.team.userId', 'user-mia')
    answerAccess(access)
    await openOrcaWeb()

    await screen.findByRole('heading', { name: title })
    expect(screen.queryAllByRole('textbox')).toEqual([])
    expect(post.mock.calls.map(([url, init]) => [url, init.body])).toEqual([
      [ACCESS_API, '{"userId":"user-mia"}']
    ])
    fireEvent.click(screen.getByRole('button', { name: 'Go to sign-in' }))
    await waitFor(() => expect(leave[way]).toHaveBeenCalledWith(page))
  }
)

it('without a team sign-in Orca Web shows its own pairing form and asks no team server', async () => {
  await openOrcaWeb()
  expect(await screen.findAllByRole('textbox')).not.toEqual([])
  expect(post).not.toHaveBeenCalled()
})

it('a person who is suspended while Orca is open reads why, in place of Orca', async () => {
  await storeConnection()
  await openOrcaWeb()
  await screen.findByText('Orca is open')
  const session = await import('../runtime/client/web-runtime-session')

  RefusingServer.refusal = teamAccessEndedMessage('suspended')
  void session.getClientForEnvironment(session.requireActiveEnvironment())

  await screen.findByRole('heading', { name: 'Your account is suspended' })
  expect(screen.queryByText('Orca is open')).toBeNull()
})

it('a person whose browser is disconnected while Orca is open reads why', async () => {
  localStorage.setItem('orca.team.userId', 'user-mia')
  answerAccess('removed')
  // Over a secure address the browser signs in with a key of its own, which the server can name as ended.
  vi.stubGlobal('isSecureContext', true)
  await (await import('../runtime/security/web-device-key-support')).initWebDeviceKeySupport()
  await storeConnection()
  await openOrcaWeb()
  await screen.findByText('Orca is open')
  const session = await import('../runtime/client/web-runtime-session')
  const { webRuntimeCredentialFor } = await import('../runtime/client/web-runtime-credentials')
  const environment = session.requireActiveEnvironment()
  session.getClientForEnvironment(environment)
  const unused = (): void => {}
  // The one that the connection uses: they are shared per connection.
  const credential = webRuntimeCredentialFor(environment, {
    forgetStoredToken: unused,
    forgetPairing: unused
  })
  const plan = await credential.nextPlan(true)
  expect(plan.kind).toBe('migrate')
  if (plan.kind === 'migrate') {
    await credential.migrated(plan, 'device-mia')
  }

  expect(await credential.deviceRevoked('device-mia')).toBe(true)

  await screen.findByRole('heading', { name: 'Your account was removed' })
  expect(screen.queryByText('Orca is open')).toBeNull()
})

it('someone who signs in for a preview while this browser is still connected is not sent back to sign in', async () => {
  await storeConnection()
  sessionStorage.setItem('orca.team.openPreview', '?preview=p-shop&path=%2F')
  history.replaceState(
    null,
    '',
    `/web-index.html#pairing=${encodeURIComponent(encodePairingOffer(OFFER))}`
  )
  RefusingServer.refusal = 'Not now.'
  await openOrcaWeb()
  expect(await screen.findAllByRole('textbox')).not.toEqual([])
  expect(leave.replace).not.toHaveBeenCalled()
})

it('logging out in one tab takes the other tabs to the sign-in page', async () => {
  await storeConnection()
  await openOrcaWeb()
  await screen.findByText('Orca is open')
  const otherTab = new BroadcastChannel('orca-team-signed-out')
  otherTab.postMessage(null)
  await waitFor(() => expect(leave.replace).toHaveBeenCalledWith('/team/sign-in?signed-out'))
  otherTab.close()
})
