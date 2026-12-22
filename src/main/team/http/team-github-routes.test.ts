import { createServer, type Server } from 'node:http'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setSecretStore } from '../../../shared/secure-storage/secret-store'
import { hashTeamPassword } from '../auth/team-secrets'
import { TeamSignInService } from '../auth/team-sign-in'
import { TeamGithubAccounts } from '../github/team-github-accounts'
import { TeamStore } from '../store/team-store'
import { TEAM_STORE_OPS, type TeamStoreRemote } from '../store/team-store-ops'
import { createTeamHttpRoutes } from './team-http-routes'

const TOKEN = 'github_pat_test_only_value'
const member = { email: 'mia@example.com', password: 'correct horse battery' }

function remote(store: TeamStore): TeamStoreRemote {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: test stand-in for the worker; each op calls the same store method.
  return Object.fromEntries(
    TEAM_STORE_OPS.map((op) => [
      op,
      // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: forwards the op's own arguments.
      async (...args: unknown[]) => (store[op] as (...a: unknown[]) => unknown).apply(store, args)
    ])
  ) as TeamStoreRemote
}

describe('team GitHub page API', () => {
  let store: TeamStore
  let server: Server
  let base: string
  let github: TeamGithubAccounts
  let memberId: string
  let ownerId: string
  let offers: number
  let answerFromGithub: () => Promise<Response>
  let sent: string[]
  let logged: string[]

  beforeEach(async () => {
    setSecretStore({
      isEncryptionAvailable: () => true,
      encryptString: (text) => Buffer.from([...Buffer.from(text)].map((byte) => byte ^ 0x5a)),
      decryptString: (cipher) => Buffer.from([...cipher].map((byte) => byte ^ 0x5a)).toString(),
      describeProtectionGap: () => null
    })
    store = TeamStore.open(':memory:')
    const passwordHash = await hashTeamPassword(member.password)
    ownerId = store.createUser({
      email: 'owner@example.com',
      displayName: 'Owner',
      role: 'owner',
      passwordHash
    }).id
    memberId = store.createUser({
      email: member.email,
      displayName: 'Mia',
      role: 'member',
      passwordHash
    }).id
    offers = 0
    const service = new TeamSignInService(remote(store), () => {
      offers += 1
      return null
    })
    github = new TeamGithubAccounts(remote(store))
    const routes = createTeamHttpRoutes(service, undefined, undefined, github)
    server = createServer((request, response) => {
      if (!routes(request, response)) {
        response.writeHead(404).end()
      }
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const address = server.address()
    base = `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}`

    answerFromGithub = async () => Response.json({ login: 'mia-on-github' })
    const realFetch = globalThis.fetch
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      if (String(input) !== 'https://api.github.com/user') {
        return realFetch(input, init)
      }
      // Building the headers keeps fetch's own check of their values.
      new Headers(init?.headers)
      return answerFromGithub()
    })
    sent = []
    logged = []
    for (const level of ['log', 'warn', 'error'] as const) {
      vi.spyOn(console, level).mockImplementation((...args) => {
        logged.push(
          args.map((arg) => (arg instanceof Error ? `${arg.stack}` : String(arg))).join(' ')
        )
      })
    }
  })

  afterEach(() => {
    vi.restoreAllMocks()
    server.close()
    store.dispose()
  })

  async function post(
    action: string,
    body: unknown
  ): Promise<{ status: number; body: Record<string, unknown> }> {
    const response = await fetch(`${base}/team/api/github/${action}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body)
    })
    const text = await response.text()
    sent.push(text)
    const json: Record<string, unknown> = JSON.parse(text)
    return { status: response.status, body: json }
  }

  function expectTokenKeptSecret(token = TOKEN): void {
    const audit = JSON.stringify(store.listAudit({ limit: 100 }))
    expect([...sent, ...logged, audit].join('\n')).not.toContain(token)
  }

  it('connects, checks and disconnects the account of the person who signs in', async () => {
    expect((await post('status', member)).body).toEqual({ connected: false, login: null })
    const connected = await post('connect', { ...member, token: ` ${TOKEN} ` })
    expect(connected).toEqual({ status: 200, body: { connected: true, login: 'mia-on-github' } })
    expect(github.tokenFor(memberId)?.token).toBe(TOKEN)
    expect(github.tokenFor(ownerId)).toBeUndefined()
    expect((await post('status', member)).body).toEqual({ connected: true, login: 'mia-on-github' })
    expect((await post('disconnect', member)).body).toEqual({ connected: false, login: null })
    expect(github.tokenFor(memberId)).toBeUndefined()
    expectTokenKeptSecret()
  })

  it('creates no sign-in session or device', async () => {
    await post('connect', { ...member, token: TOKEN })
    expect(offers).toBe(0)
    expect(store.listDevices()).toEqual([])
    expect(store.listSessions(memberId)).toEqual([])
  })

  it('changes nothing for a wrong password, and locks out repeated failures', async () => {
    const wrong = { ...member, password: 'not the password', token: TOKEN }
    for (let i = 0; i < 10; i += 1) {
      expect((await post('connect', wrong)).status).toBe(401)
    }
    expect(github.tokenFor(memberId)).toBeUndefined()
    expect((await post('connect', { ...member, token: TOKEN })).status).toBe(429)
    const signIn = await fetch(`${base}/team/api/sign-in`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(member)
    })
    expect(signIn.status).toBe(429)
    expectTokenKeptSecret()
  })

  it('refuses a suspended member', async () => {
    store.setUserStatus(memberId, 'suspended', ownerId)
    for (const action of ['status', 'connect', 'disconnect']) {
      expect((await post(action, { ...member, token: TOKEN })).status).toBe(401)
    }
    expect(github.tokenFor(memberId)).toBeUndefined()
  })

  it('says why a token was refused, without repeating it', async () => {
    answerFromGithub = async () => new Response('{}', { status: 401 })
    const refused = await post('connect', { ...member, token: TOKEN })
    expect(refused.status).toBe(400)
    expect(refused.body.message).toBe('GitHub did not accept that token.')

    answerFromGithub = async () => {
      throw new Error(`connect failed for ${TOKEN}`)
    }
    const unreachable = await post('connect', { ...member, token: TOKEN })
    expect(unreachable.status).toBe(400)
    expect(unreachable.body.message).toContain('could not check that token right now')

    const broken = await post('connect', { ...member, token: `${TOKEN}\nmore` })
    expect(broken.status).toBe(400)
    expect(broken.body.message).toBe('That does not look like a GitHub token.')

    expect((await post('connect', member)).status).toBe(400)
    expect(github.tokenFor(memberId)).toBeUndefined()
    expectTokenKeptSecret()
  })

  it('serves the page, and links to it from the sign-in page', async () => {
    const page = await fetch(`${base}/team/github`)
    expect(page.status).toBe(200)
    expect(page.headers.get('cache-control')).toBe('no-store')
    expect(await page.text()).toContain('Your GitHub account')
    expect(await (await fetch(`${base}/team/sign-in`)).text()).toContain('href="/team/github"')
  })
})
