import { createServer, type Server } from 'node:http'
import { afterEach, describe, expect, it } from 'vitest'
import { TeamSignInService } from '../auth/team-sign-in'
import { TeamStore } from '../store/team-store'
import { TEAM_STORE_OPS, type TeamStoreRemote } from '../store/team-store-ops'
import { createTeamHttpRoutes } from './team-http-routes'
import { parseTrustedProxies, type TrustedProxies } from './team-trusted-proxies'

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

describe('team API', () => {
  const servers: Server[] = []
  const stores: TeamStore[] = []
  afterEach(() => {
    servers.splice(0).forEach((server) => server.close())
    stores.splice(0).forEach((store) => store.dispose())
  })

  async function start(
    proxies?: TrustedProxies
  ): Promise<{ store: TeamStore; service: TeamSignInService; post: PostFn; minted: string[] }> {
    const store = TeamStore.open(':memory:')
    stores.push(store)
    const minted: string[] = []
    const service = new TeamSignInService(remote(store), ({ name, userId, phone }) => {
      const deviceId = `device-${minted.length + 1}-${userId}`
      minted.push(name)
      return {
        deviceId,
        pairingUrl: `orca://pair#${phone ? 'phone-' : ''}${deviceId}`,
        webClientUrl: null,
        offerExpiresAt: null
      }
    })
    const routes = createTeamHttpRoutes(service, undefined, proxies)
    const server = createServer((request, response) => {
      if (!routes(request, response)) {
        response.writeHead(404).end()
      }
    })
    servers.push(server)
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const address = server.address()
    const port = typeof address === 'object' && address ? address.port : 0
    const post: PostFn = async (path, body, headers = {}) => {
      const response = await fetch(`http://127.0.0.1:${port}/team/api/${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...headers },
        body: JSON.stringify(body)
      })
      const json: Record<string, unknown> = await response.json()
      return { status: response.status, body: json }
    }
    return { store, service, post, minted }
  }

  type PostFn = (
    path: string,
    body: unknown,
    headers?: Record<string, string>
  ) => Promise<{ status: number; body: Record<string, unknown> }>

  const owner = {
    email: 'Owner@Example.com',
    displayName: 'Owner',
    password: 'correct horse battery'
  }

  it('sets up the owner only from the server itself, never through the tunnel, and only once', async () => {
    const { post } = await start()
    expect((await post('setup-owner', owner, { 'cf-connecting-ip': '203.0.113.9' })).status).toBe(
      403
    )
    expect((await post('setup-owner', owner)).status).toBe(201)
    expect((await post('setup-owner', { ...owner, email: 'x@example.com' })).status).toBe(409)
  })

  it('lets a visitor become the owner only with the setup code, and only the first time', async () => {
    const { store, service, post } = await start()
    const visitor = { 'cf-connecting-ip': '203.0.113.9' }
    const setupCode = (await service.ownerSetupCode()) ?? ''
    expect(setupCode).toMatch(/^([0-9A-HJKMNP-TV-Z]{5}-){3}[0-9A-HJKMNP-TV-Z]{5}$/)
    const wrong = await post('setup-owner', { ...owner, setupCode: '00000-00000' }, visitor)
    expect(wrong.status).toBe(401)
    // A wrong code is refused on the server itself too, rather than treated as the command.
    expect((await post('setup-owner', { ...owner, setupCode: '' })).status).toBe(400)
    expect(store.getOwner()).toBeNull()

    const typed = setupCode.toLowerCase().replaceAll('-', ' ')
    const done = await post('setup-owner', { ...owner, setupCode: typed }, visitor)
    expect(done.status).toBe(201)
    expect(store.userIdForDevice(`device-1-${store.getOwner()?.id}`)).toBe(store.getOwner()?.id)

    const again = { ...owner, email: 'x@example.com', setupCode }
    expect((await post('setup-owner', again, visitor)).status).toBe(409)
    expect(await service.ownerSetupCode()).toBeNull()
  })

  it('stops guessing at the setup code after repeated failures', async () => {
    const { service, post } = await start()
    const setupCode = await service.ownerSetupCode()
    for (let i = 0; i < 10; i += 1) {
      const guess = { ...owner, email: `${i}@example.com`, setupCode: `guess ${i}` }
      expect((await post('setup-owner', guess)).status).toBe(401)
    }
    expect((await post('setup-owner', { ...owner, setupCode })).status).toBe(429)
  })

  it('says what is wrong with a password that is too short', async () => {
    const { post } = await start()
    const setUp = await post('setup-owner', { ...owner, password: 'short' })
    expect(setUp.status).toBe(400)
    expect(setUp.body.message).toBe('The password needs at least 10 characters.')
    await post('setup-owner', owner)
    const joined = await post('invites/redeem', { ...owner, token: 'any', password: 'short' })
    expect(joined.status).toBe(400)
  })

  it('links the minted device to the person who signed in, and refuses wrong passwords', async () => {
    const { store, post, minted } = await start()
    await post('setup-owner', owner)
    const ok = await post('sign-in', { email: 'owner@example.com', password: owner.password })
    expect(ok.status).toBe(200)
    const ownerId = store.getOwner()?.id
    expect(store.userIdForDevice(`device-1-${ownerId}`)).toBe(ownerId)
    const bad = await post('sign-in', { email: 'owner@example.com', password: 'wrong password!' })
    expect(bad.status).toBe(401)
    expect(minted).toHaveLength(1)
  })

  it('gives a phone a link made for phones, and the code to scan it from', async () => {
    const { store, post } = await start()
    await post('setup-owner', owner)
    const signIn = (clientKind: string) => post('sign-in', { ...owner, clientKind })
    const phone = (await signIn('mobile')).body
    expect(phone.pairingUrl).toBe(`orca://pair#phone-device-1-${store.getOwner()?.id}`)
    expect(phone.pairingQr).toMatch(/^data:image\/png;base64,/)
    const computer = (await signIn('desktop')).body
    expect(computer.pairingUrl).not.toContain('phone')
    expect(computer.pairingQr).toBeUndefined()
    // Both can be ended like any other sign-in.
    expect(store.listSessions(store.getOwner()!.id)).toHaveLength(2)
  })

  it('locks out an address after repeated failures', async () => {
    const { post } = await start()
    await post('setup-owner', owner)
    const attempt = () =>
      post('sign-in', { email: 'nobody@example.com', password: 'not the password' })
    for (let i = 0; i < 10; i += 1) {
      expect((await attempt()).status).toBe(401)
    }
    expect((await attempt()).status).toBe(429)
    expect(
      (await post('sign-in', { email: 'owner@example.com', password: owner.password })).status
    ).toBe(429)
  })

  it("keeps one visitor's failures behind the tunnel from locking out another", async () => {
    const { post } = await start()
    await post('setup-owner', owner)
    const from = (address: string) => ({ 'cf-connecting-ip': address })
    for (let i = 0; i < 11; i += 1) {
      await post('sign-in', { email: 'nobody@example.com', password: 'wrong' }, from('203.0.113.9'))
    }
    const signIn = { email: 'owner@example.com', password: owner.password }
    expect((await post('sign-in', signIn, from('203.0.113.9'))).status).toBe(429)
    expect((await post('sign-in', signIn, from('198.51.100.7'))).status).toBe(200)
  })

  it('ignores the visitor address from a peer that is not a named proxy', async () => {
    const { post } = await start(parseTrustedProxies('172.30.68.1'))
    await post('setup-owner', owner)
    for (let i = 0; i < 10; i += 1) {
      await post(
        'sign-in',
        { email: 'nobody@example.com', password: 'wrong' },
        { 'cf-connecting-ip': `203.0.113.${i}` }
      )
    }
    const signIn = { email: 'owner@example.com', password: owner.password }
    expect((await post('sign-in', signIn, { 'cf-connecting-ip': '198.51.100.7' })).status).toBe(429)
  })
})
