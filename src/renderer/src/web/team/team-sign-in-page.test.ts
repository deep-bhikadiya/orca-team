// @vitest-environment happy-dom
import { createServer, get, type Server, type ServerResponse } from 'node:http'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { encodePairingOffer } from '../../../../shared/remote-runtime/pairing/pairing'
import { decideWebPairingStartup, readPairingInputFromLocation } from '../pairing/web-pairing'
import {
  clearStoredWebRuntimeEnvironment,
  createStoredWebRuntimeEnvironment,
  readStoredWebRuntimeEnvironment,
  saveStoredWebRuntimeEnvironment
} from '../pairing/web-runtime-environment'

// The server's half. Loaded this way because the type checker keeps the two halves of Orca apart.
const { sendTeamWebPage } = await vi.importActual<{
  sendTeamWebPage: (response: ServerResponse, page: 'sign-in') => void
}>('../../../../main/team/http/team-web-pages')
const { createWebClientUrl } = await vi.importActual<{
  createWebClientUrl: (endpoint: string, pairingUrl: string) => string
}>('../../../../main/runtime/rpc/server/runtime-rpc-pairing-types')

const OFFER = {
  v: 2 as const,
  endpoint: 'wss://team.example.com/runtime',
  deviceToken: 'made-up-device',
  publicKeyB64: Buffer.alloc(32, 7).toString('base64'),
  scope: 'runtime' as const
}
let server: Server
let deletedDatabases: string[]

beforeEach(async () => {
  server = createServer((_request, response) => sendTeamWebPage(response, 'sign-in'))
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  localStorage.clear()
  sessionStorage.clear()
  deletedDatabases = []
  vi.stubGlobal('indexedDB', {
    databases: async () => [{ name: 'orca-transcripts' }],
    deleteDatabase: (name: string) => {
      deletedDatabases.push(name)
      const request: { onsuccess?: () => void } = {}
      queueMicrotask(() => request.onsuccess?.())
      return request
    }
  })
})

afterEach(() => {
  clearStoredWebRuntimeEnvironment()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  server.close()
})

/** Opens the page that the server sends, and runs its script, as the browser does. */
async function openSignInPage(search: string): Promise<void> {
  const address = server.address()
  const html = await new Promise<string>((resolve, reject) => {
    get({ host: '127.0.0.1', port: typeof address === 'object' ? address?.port : 0 }, (answer) => {
      let text = ''
      answer.setEncoding('utf8').on('data', (chunk) => (text += chunk))
      answer.on('end', () => resolve(text))
    }).on('error', reject)
  })
  const [, body, script] =
    /<body data-page="sign-in">([\s\S]*)<script nonce="\w+">([\s\S]*)<\/script>/.exec(html) ?? []
  history.replaceState(null, '', `/team/sign-in${search}`)
  document.body.dataset.page = 'sign-in'
  document.body.innerHTML = body ?? ''
  new Function(script ?? '')()
}

const lead = (): string => document.querySelector('p.lead')?.textContent ?? ''

it('a link to the logged-out page does not log out someone whose connection Orca Web still holds', async () => {
  saveStoredWebRuntimeEnvironment(createStoredWebRuntimeEnvironment({ name: 'Team', offer: OFFER }))
  await openSignInPage('?signed-out')
  expect(lead()).toBe('Use the email and password for your team account.')
  expect(readStoredWebRuntimeEnvironment()?.endpoints[0]?.deviceToken).toBe('made-up-device')
})

it('after a log-out the page forgets everything Orca Web kept in this browser', async () => {
  saveStoredWebRuntimeEnvironment(createStoredWebRuntimeEnvironment({ name: 'Team', offer: OFFER }))
  clearStoredWebRuntimeEnvironment()
  localStorage.setItem('orca.drafts', 'half a prompt')
  sessionStorage.setItem('orca.tabs', 'open tabs')
  await openSignInPage('?signed-out')
  expect(lead()).toBe('You are logged out.')
  await vi.waitFor(() => expect(deletedDatabases).toEqual(['orca-transcripts']))
  expect([localStorage.length, sessionStorage.length]).toEqual([0, 0])
})

it('signing in opens Orca Web already connected, and clears what the person before left', async () => {
  localStorage.setItem('orca.team.userId', 'user-sam')
  localStorage.setItem('orca.drafts', "Sam's half prompt")
  const webClientUrl = createWebClientUrl(OFFER.endpoint, encodePairingOffer(OFFER))
  const post = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(async () =>
    Response.json({ user: { id: 'user-mia' }, webClientUrl })
  )
  vi.stubGlobal('fetch', post)
  const open = vi.spyOn(window.location, 'replace').mockImplementation(() => {})

  await openSignInPage('')
  for (const [id, value] of [
    ['email', 'mia@example.com'],
    ['password', 'made up password']
  ]) {
    document.getElementById(id)?.setAttribute('value', value)
  }
  document.querySelector<HTMLButtonElement>('#submit')?.click()

  await vi.waitFor(() => expect(open).toHaveBeenCalledTimes(1))
  expect(post.mock.calls[0]?.[0]).toBe('/team/api/sign-in')
  expect(JSON.parse(String(post.mock.calls[0]?.[1].body))).toEqual({
    email: 'mia@example.com',
    password: 'made up password',
    clientKind: 'web'
  })
  expect(localStorage.getItem('orca.drafts')).toBeNull()

  const opened = new URL(String(open.mock.calls[0]?.[0]))
  expect(opened.origin).toBe('https://team.example.com')
  const startup = decideWebPairingStartup({
    initialPairingInput: readPairingInputFromLocation(opened),
    storedEnvironment: readStoredWebRuntimeEnvironment()
  })
  expect(startup).toMatchObject({
    kind: 'auto-save-runtime-offer',
    offer: { endpoint: 'wss://team.example.com/runtime', deviceToken: 'made-up-device' }
  })
})
