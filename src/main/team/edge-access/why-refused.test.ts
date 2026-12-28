// @orca-isolated-worker -- uses the inline environment store and closes its process-wide owner.
// A real team server, and the desktop app's own code for a server that it is paired with.
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { addEnvironmentFromPairingCode } from '../../../shared/remote-runtime/host-store/runtime-environment-store'
import {
  closeEnvironmentStore,
  useInlineEnvironmentStoreForCli
} from '../../../shared/remote-runtime/host-store/runtime-environment-store-worker-client'
import {
  encodePairingOffer,
  parsePairingCode
} from '../../../shared/remote-runtime/pairing/pairing'
import { removeTempDirs } from '../../../shared/testing/remove-temp-dirs.test-support'
import {
  getRuntimeEnvironmentStatusOwner,
  getRuntimeEnvironmentStatusSnapshot,
  resetRuntimeEnvironmentStatusOwners
} from '../../ipc/runtime-environments/connections/runtime-environment-request-connections'
import {
  handleManagedSharedControlRefusal,
  recoverRefusedManagedPairing
} from '../../ipc/runtime-environments/pairing/runtime-environment-managed-pairing-refusal'
import { setRefusedPairingHandlers } from '../../ipc/runtime-environments/pairing/runtime-environment-pairing-refusal-registry'
import {
  enter,
  newProfile,
  post,
  startServer
} from '../../orcad/host-runtime/orcad-team-mode-start.test-support'

const OLIVIA = { email: 'olivia@example.com', displayName: 'Olivia', password: 'a long password' }
const MIA = { email: 'mia@example.com', displayName: 'Mia', password: 'another long password' }
const Invited = z.object({ url: z.string() })
const Joined = z.object({ user: z.object({ id: z.string() }), pairingUrl: z.string() })

const tempDirs: string[] = []
afterEach(async () => {
  resetRuntimeEnvironmentStatusOwners()
  await removeTempDirs(tempDirs.splice(0))
})
beforeAll(() => {
  useInlineEnvironmentStoreForCli()
})
afterAll(() => closeEnvironmentStore())

it.each([
  ['was removed', 'team.members.setStatus', { status: 'removed' }, 'removed'],
  ['only lost this sign-in', 'team.members.resetAccess', {}, undefined]
])(
  'someone who %s is cut off at once, and their app knows which it was',
  async (_case, method, params, teamAccessEnded) => {
    const server = await startServer(newProfile(), {
      ORCA_TEAM_MODE: '1',
      ORCA_TEAM_PUBLIC_ADDRESS: 'https://team.example.com'
    })
    await post(server, 'setup-owner', OLIVIA)
    const olivia = await enter(server, 'sign-in', OLIVIA)
    const { url } = Invited.parse(
      await olivia.call('team.invites.create', { role: 'member', expiresInHours: 1 })
    )
    const token = new URLSearchParams(new URL(url).hash.slice(1)).get('invite')
    const mia = Joined.parse((await post(server, 'invites/redeem', { ...MIA, token })).answer)

    const miasComputer = mkdtempSync(join(tmpdir(), 'why-refused-'))
    tempDirs.push(miasComputer)
    const offer = parsePairingCode(mia.pairingUrl)
    const { id } = await addEnvironmentFromPairingCode(miasComputer, {
      name: 'Team',
      // The link names the public address. Its tunnel ends at this port.
      pairingCode: encodePairingOffer({ ...offer!, endpoint: `ws://127.0.0.1:${server.port}` })
    })
    setRefusedPairingHandlers({
      recover: (environmentId) => recoverRefusedManagedPairing(miasComputer, environmentId),
      sharedControl: (environmentId, key) =>
        handleManagedSharedControlRefusal(miasComputer, environmentId, key),
      connectRequested: () => {}
    })
    const shows = () => getRuntimeEnvironmentStatusSnapshot(id)
    const openApp = async () =>
      (await getRuntimeEnvironmentStatusOwner(miasComputer, id)).activate()
    await openApp()
    await vi.waitFor(
      () => expect(shows()).toMatchObject({ verification: 'verified', transport: 'ready' }),
      15_000
    )

    await olivia.call(method, { userId: mia.user.id, ...params })
    const refused = { verification: 'blocked', blockedReason: 'access-revoked' }
    await vi.waitFor(() => expect(shows()).toMatchObject(refused), 15_000)
    expect(shows()?.teamAccessEnded).toBe(teamAccessEnded)

    // The same for an app that was closed when it happened.
    resetRuntimeEnvironmentStatusOwners()
    await openApp()
    await vi.waitFor(() => expect(shows()).toMatchObject(refused), 15_000)
    expect(shows()?.teamAccessEnded).toBe(teamAccessEnded)
  },
  /* It starts a whole server. */ 120_000
)
