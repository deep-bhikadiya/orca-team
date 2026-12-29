// @orca-isolated-worker -- uses the inline environment store and closes its process-wide owner.
// The desktop app's own sign-in against a real team server on a throwaway profile.
import { createServer } from 'node:http'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, beforeAll, expect, it } from 'vitest'
import { z } from 'zod'
import {
  closeEnvironmentStore,
  useInlineEnvironmentStoreForCli
} from '../../../shared/remote-runtime/host-store/runtime-environment-store-worker-client'
import {
  listEnvironments,
  removeEnvironment
} from '../../../shared/remote-runtime/host-store/runtime-environment-store'
import { removeTempDirs } from '../../../shared/testing/remove-temp-dirs.test-support'
import type { TeamAppSignInRequest } from '../../../shared/team/app-sign-in/team-app-sign-in'
import { resetRuntimeEnvironmentStatusOwners } from '../../ipc/runtime-environments/connections/runtime-environment-request-connections'
import {
  enter,
  newProfile,
  post,
  startServer
} from '../../orcad/host-runtime/orcad-team-mode-start.test-support'
import { signInToTeamServer } from './team-app-sign-in'

const OLIVIA = { email: 'olivia@example.com', displayName: 'Olivia', password: 'a long password' }
const MIA = { email: 'mia@example.com', displayName: 'Mia', password: 'another long password' }
const Invited = z.object({ token: z.string() })

const computer = mkdtempSync(join(tmpdir(), 'team-app-sign-in-'))
const servers: ReturnType<typeof createServer>[] = []
beforeAll(() => {
  useInlineEnvironmentStoreForCli()
})
afterEach(() => {
  resetRuntimeEnvironmentStatusOwners()
  servers.splice(0).forEach((server) => server.close())
})
afterAll(async () => {
  await closeEnvironmentStore()
  await removeTempDirs([computer])
})

const signIn = (request: TeamAppSignInRequest) => signInToTeamServer(computer, request, () => {})

it(
  'signs in, joins with an invite and signs in again, and mixes up no two people',
  async () => {
    const server = await startServer(newProfile(), { ORCA_TEAM_MODE: '1' })
    const address = `127.0.0.1:${server.port}`
    const { email, password } = OLIVIA
    expect(await signIn({ address, email, password })).toMatchObject({ problem: 'not-set-up' })
    await post(server, 'setup-owner', OLIVIA)

    expect(await signIn({ address, email, password: 'a wrong password' })).toEqual({
      ok: false,
      problem: 'credentials'
    })
    expect(await listEnvironments(computer)).toEqual([])

    const first = await signIn({ address, email, password })
    if (!first.ok) {
      throw new Error(`could not sign in: ${JSON.stringify(first)}`)
    }
    expect(first).toMatchObject({ displayName: 'Olivia', updatedExisting: false })
    // Nothing that signs in or connects reaches the window.
    expect(JSON.stringify(first)).not.toMatch(/orca:|deviceToken|a long password/)
    const { id } = first.environment

    const olivia = await enter(server, 'sign-in', OLIVIA)
    const again = { address, email, password, environmentId: id }
    expect(await signIn({ ...again, knownPeople: { [id]: [olivia.user.id] } })).toMatchObject({
      ok: true,
      updatedExisting: true,
      environment: { id, name: first.environment.name }
    })

    const { token } = Invited.parse(
      await olivia.call('team.invites.create', { role: 'member', expiresInHours: 1 })
    )
    const joining = { ...MIA, address: `${address}/team/join#invite=${token}` }
    // Mia's account is made, but this computer still holds what Olivia had open.
    expect(await signIn({ ...joining, knownPeople: { [id]: [olivia.user.id] } })).toEqual({
      ok: false,
      problem: 'other-person',
      environmentId: id,
      name: first.environment.name,
      accountCreated: true
    })
    expect(await signIn(joining)).toMatchObject({ ok: false, problem: 'invite' })
    await removeEnvironment(computer, id)
    expect(
      await signIn({ address, email: MIA.email, password: MIA.password, knownPeople: {} })
    ).toMatchObject({ ok: true, displayName: 'Mia', updatedExisting: false })

    for (let tries = 0; tries < 20; tries++) {
      await signIn({ address, email: 'sam@example.com', password: 'guess' })
    }
    expect(await signIn({ address, email, password })).toEqual({
      ok: false,
      problem: 'rate-limited'
    })
  },
  /* It starts a whole server. */ 120_000
)

it('sends a password only to a team server, and tells what else is at the address', async () => {
  const asked: string[] = []
  const start = async (status: number, body: string): Promise<string> => {
    const other = createServer((request, response) => {
      asked.push(`${request.method} ${request.url}`)
      response.writeHead(status, { 'content-type': 'text/html' }).end(body)
    })
    other.on('upgrade', (_request, socket) => socket.end(`HTTP/1.1 ${status} No\r\n\r\n`))
    servers.push(other)
    await new Promise<void>((resolve) => other.listen(0, '127.0.0.1', resolve))
    const at = other.address()
    return `http://127.0.0.1:${typeof at === 'object' && at ? at.port : 0}`
  }
  const who = { email: MIA.email, password: MIA.password }
  const website = await start(404, '<title>A website</title>')
  expect(await signIn({ ...who, address: website })).toMatchObject({ problem: 'not-team-server' })
  const down = await start(502, 'Bad gateway')
  expect(await signIn({ ...who, address: down })).toMatchObject({ problem: 'unreachable' })
  expect(asked).toEqual(['GET /team/api/status', 'GET /team/api/status'])
  servers.splice(0).forEach((server) => server.close())
  expect(await signIn({ ...who, address: website })).toMatchObject({ problem: 'unreachable' })
})
