import { createServer, type Server } from 'node:http'
import { afterEach, describe, expect, it } from 'vitest'
import { TeamSignInService } from '../auth/team-sign-in'
import { TeamStore } from '../store/team-store'
import { TEAM_STORE_OPS, type TeamStoreRemote } from '../store/team-store-ops'
import { createTeamHttpRoutes } from './team-http-routes'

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

  async function start(): Promise<{ store: TeamStore; post: PostFn; minted: string[] }> {
    const store = TeamStore.open(':memory:')
    stores.push(store)
    const minted: string[] = []
    const service = new TeamSignInService(remote(store), ({ name, userId }) => {
      const deviceId = `device-${minted.length + 1}-${userId}`
      minted.push(name)
      return {
        deviceId,
        pairingUrl: `orca://pair#${deviceId}`,
        webClientUrl: null,
        offerExpiresAt: null
      }
    })
    const routes = createTeamHttpRoutes(service)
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
    return { store, post, minted }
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
})
