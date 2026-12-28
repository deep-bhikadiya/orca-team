// @vitest-environment happy-dom
import type { ServerResponse } from 'node:http'
import { afterEach, expect, it, vi } from 'vitest'
import { sendTeamWebPage, type TeamWebPage } from './team-web-pages'

const LINK = 'orca://pair?code=made-up'

/** Opens the page the server sends, and runs its script as the browser does. */
function open(page: TeamWebPage, address: string): { policy: string } {
  let html = ''
  let policy = ''
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the page only uses these two methods.
  const response = {
    writeHead: (_status: number, headers: Record<string, string>) => {
      policy = headers['content-security-policy']
    },
    end: (body: string) => {
      html = body
    }
  } as unknown as ServerResponse
  sendTeamWebPage(response, page)
  history.replaceState(null, '', address)
  const sent = new DOMParser().parseFromString(html, 'text/html')
  document.body.dataset.page = page
  document.body.innerHTML = sent.body.innerHTML
  new Function(sent.querySelector('script')?.textContent ?? '')()
  return { policy }
}

const linkOf = (id: string): string | null | undefined =>
  document.getElementById(id)?.getAttribute('href')

afterEach(() => {
  vi.unstubAllGlobals()
})

// An invite works once: without its code, the person who used it for the app is left with nothing.
it('gives someone who joins for the app the code that their invite pays for', async () => {
  const request = vi.fn(async () => Response.json({ pairingUrl: LINK, webClientUrl: null }))
  vi.stubGlobal('fetch', request)
  open('join', '/team/join#invite=one-use')
  // The invite moves along in the fragment, which browsers never send.
  expect(linkOf('mode-link')).toMatch(/\/team\/join\?for=app#invite=one-use$/)

  const { policy } = open('join', '/team/join?for=app#invite=one-use')
  expect(policy).toMatch(/^default-src 'none'; .*script-src 'nonce-\w+'; connect-src 'self';/)
  const answers = { displayName: 'Mia', email: 'mia@example.com', password: 'a long password' }
  for (const [id, value] of Object.entries(answers)) {
    document.querySelector<HTMLInputElement>(`#${id}`)?.setAttribute('value', value)
  }
  document.querySelector('form')?.requestSubmit()
  await vi.waitFor(() => expect(linkOf('open-app')).toBe(LINK))
  expect(document.querySelector<HTMLTextAreaElement>('#pairing')?.value).toBe(LINK)
  expect(document.getElementById('code')?.hidden).toBe(false)
  const [path, init] = vi.mocked(fetch).mock.calls[0]
  expect(path).toBe('/team/api/invites/redeem')
  expect(JSON.parse(String(init?.body))).toMatchObject({ token: 'one-use', clientKind: 'desktop' })
})
