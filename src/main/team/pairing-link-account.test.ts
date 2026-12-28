// @orca-isolated-worker -- uses the inline environment store and closes its process-wide owner.
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { z } from 'zod'
import {
  closeEnvironmentStore,
  useInlineEnvironmentStoreForCli
} from '../../shared/remote-runtime/host-store/runtime-environment-store-worker-client'
import { encodePairingOffer, parsePairingCode } from '../../shared/remote-runtime/pairing/pairing'
import { removeTempDirs } from '../../shared/testing/remove-temp-dirs.test-support'
import { verifyAndAddRuntimeEnvironmentFromPairingCode } from '../ipc/runtime-environments/pairing/runtime-environment-pairing-verification'
import {
  newProfile,
  post,
  startServer
} from '../orcad/host-runtime/orcad-team-mode-start.test-support'
import { setTeamRuntime } from './admin/team-runtime'
import { setActiveTeamDirectory } from './authz/team-directory'
import { pairingLinkAccount } from './pairing-link-account'

const OLIVIA = { email: 'olivia@example.com', displayName: 'Olivia', password: 'a long password' }

const computer = mkdtempSync(join(tmpdir(), 'pairing-link-account-'))
beforeAll(() => {
  useInlineEnvironmentStoreForCli()
})
afterAll(async () => {
  await closeEnvironmentStore()
  await removeTempDirs([computer])
})

it(
  'names the account of a link without using the link up, and only a server without accounts names none',
  async () => {
    const server = await startServer(newProfile(), {
      ORCA_TEAM_MODE: '1',
      ORCA_TEAM_PUBLIC_ADDRESS: 'https://team.example.com'
    })
    await post(server, 'setup-owner', OLIVIA)
    const signIn = async (): Promise<string> => {
      const { answer } = await post(server, 'sign-in', OLIVIA)
      const offer = parsePairingCode(z.object({ pairingUrl: z.string() }).parse(answer).pairingUrl)
      // The link names the public address. Its tunnel ends at this port.
      return encodePairingOffer({ ...offer!, endpoint: `ws://127.0.0.1:${server.port}` })
    }
    const [link, unused] = [await signIn(), await signIn()]
    expect(await pairingLinkAccount(link)).toEqual({ ok: true, email: 'olivia@example.com' })

    const added = await verifyAndAddRuntimeEnvironmentFromPairingCode(computer, {
      name: 'Team',
      pairingCode: link,
      allowLoopback: true
    })
    expect(added.ok).toBe(true)
    // Not "no account": that would let the app save it without asking.
    expect(await pairingLinkAccount(link)).toMatchObject({ ok: false, kind: 'access-link-invalid' })

    setActiveTeamDirectory(null)
    setTeamRuntime(null)
    expect(await pairingLinkAccount(unused)).toEqual({ ok: true, email: null })
  },
  /* It starts a whole server. */ 120_000
)
