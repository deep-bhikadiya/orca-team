// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { GITHUB_PAGE_BODY, GITHUB_PAGE_SCRIPT } from './team-github-page'

function field(id: string): HTMLInputElement {
  const element = document.getElementById(id)
  if (!(element instanceof HTMLInputElement)) {
    throw new Error(`no field ${id}`)
  }
  return element
}

const textOf = (id: string): string => document.getElementById(id)?.textContent ?? ''

describe('team GitHub page', () => {
  const request = vi.fn<(url: string, init: RequestInit) => Promise<Response>>()

  beforeEach(() => {
    document.body.innerHTML = GITHUB_PAGE_BODY
    request.mockReset()
    vi.stubGlobal('fetch', request)
    // Runs the page's own constant script, as the browser does.
    new Function(GITHUB_PAGE_SCRIPT)()
    field('email').value = 'mia@example.com'
    field('password').value = 'team password'
    field('token').value = 'github_pat_x'
  })

  function press(action: string): void {
    document.querySelector<HTMLButtonElement>(`button[value="${action}"]`)?.click()
  }

  it('sends the token in the body only, then clears it and the password', async () => {
    request.mockResolvedValue(Response.json({ connected: true, login: 'mia-gh' }))
    press('connect')
    await vi.waitFor(() => expect(textOf('result')).toContain('Connected as mia-gh.'))
    const [url, init] = request.mock.calls[0]
    expect(url).toBe('/team/api/github/connect')
    expect(JSON.parse(String(init.body))).toEqual({
      email: 'mia@example.com',
      password: 'team password',
      token: 'github_pat_x'
    })
    expect([field('password').value, field('token').value]).toEqual(['', ''])
  })

  it('leaves the token out of a check, and asks for one before connecting', async () => {
    request.mockResolvedValue(Response.json({ connected: false, login: null }))
    press('status')
    await vi.waitFor(() => expect(textOf('result')).toBe('No GitHub account is connected.'))
    expect(String(request.mock.calls[0][1].body)).not.toContain('github_pat_x')
    await vi.waitFor(() => expect(document.querySelector('button:disabled')).toBeNull())
    field('password').value = 'team password'
    press('connect')
    expect(textOf('error')).toBe('Paste your GitHub token first.')
    expect(request).toHaveBeenCalledTimes(1)
  })

  it('clears the refused field and shows why', async () => {
    request.mockResolvedValue(
      Response.json({ message: 'GitHub did not accept that token.' }, { status: 400 })
    )
    press('connect')
    await vi.waitFor(() => expect(textOf('error')).toBe('GitHub did not accept that token.'))
    expect([field('password').value, field('token').value]).toEqual(['team password', ''])
  })
})
