// Orca Team: signs in to a team server from inside the desktop app. The server answers with a one-time link,
// which is used up here: neither the link nor the password is saved, logged or handed back to the window.
import { ipcMain } from 'electron'
import { z } from 'zod'
import { defaultServerNameForAccessLink } from '../../../shared/remote-runtime/host-catalog/runtime-host-default-name'
import { findEnvironmentWithHostKey } from '../../../shared/remote-runtime/host-catalog/runtime-environment-host-key-match'
import { listEnvironments } from '../../../shared/remote-runtime/host-store/runtime-environment-store'
import {
  classifyRemotePairingHostname,
  parseHostAccessLink
} from '../../../shared/remote-runtime/pairing/remote-pairing-address'
import { lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'
import type {
  TeamAppSignInFailure,
  TeamAppSignInRequest,
  TeamAppSignInResult
} from '../../../shared/team/app-sign-in/team-app-sign-in'
import { parseTeamServerAddress } from '../../../shared/team/app-sign-in/team-server-address'
import {
  verifyAndAddRuntimeEnvironmentFromPairingCode,
  verifyAndRepairRuntimeEnvironmentFromPairingCode
} from '../../ipc/runtime-environments/pairing/runtime-environment-pairing-verification'
import { publishVerifiedPairing } from '../../ipc/runtime-environments/pairing/runtime-environment-verified-pairing-publish'
import {
  MACHINE_NAME_PUBLISH_WAIT_MS,
  RuntimeMachineName
} from '../../runtime/hosts/platform-probe/runtime-machine-name'
import { findTeamServer, postToTeamServer, type TeamApiAnswer } from './team-server-lookup'

type InvalidateTransport = (environmentId: string) => Promise<void> | void

const Request = lazyZodSchema(() =>
  z.object({
    address: z.string(),
    email: z.string(),
    password: z.string(),
    displayName: z.string().optional(),
    environmentId: z.string().optional(),
    knownPeople: z.record(z.string(), z.array(z.string())).optional()
  })
)
const SignedIn = lazyZodSchema(() =>
  z.object({
    user: z.object({ id: z.string(), displayName: z.string() }),
    pairingUrl: z.string()
  })
)
const Refused = lazyZodSchema(() => z.object({ error: z.string(), message: z.string() }))

const machineName = new RuntimeMachineName(() => undefined)

/** What this computer is called in the person's list of devices. */
async function deviceName(): Promise<string> {
  await machineName.readyWithin(MACHINE_NAME_PUBLISH_WAIT_MS)
  return machineName.read()
}

function refusal({ status, body }: TeamApiAnswer, origin: string): TeamAppSignInFailure {
  const refused = Refused.safeParse(body)
  if (status === 429) {
    return { problem: 'rate-limited' }
  }
  if (!refused.success) {
    return { problem: 'unreachable', origin }
  }
  const { error, message } = refused.data
  switch (error) {
    case 'invalid_credentials':
      return { problem: 'credentials' }
    case 'not_set_up':
      return { problem: 'not-set-up', origin }
    case 'email_taken':
      return { problem: 'email-taken' }
    case 'invite_unusable':
      return { problem: 'invite', message }
    default:
      return { problem: 'refused', message }
  }
}

export async function signInToTeamServer(
  userDataPath: string,
  request: TeamAppSignInRequest,
  invalidateTransport: InvalidateTransport
): Promise<TeamAppSignInResult> {
  const address = parseTeamServerAddress(request.address)
  if (!address.ok) {
    return { ok: false, problem: 'address', detail: address.problem }
  }
  const server = await findTeamServer(address.origins)
  if ('problem' in server) {
    return { ok: false, ...server }
  }
  const { origin } = server
  const joining = address.invite !== null && request.displayName !== undefined
  const answer = await postToTeamServer(origin, joining ? 'invites/redeem' : 'sign-in', {
    email: request.email,
    password: request.password,
    clientKind: 'desktop',
    deviceName: await deviceName(),
    ...(joining ? { token: address.invite, displayName: request.displayName } : {})
  }).catch(() => null)
  if (!answer) {
    return { ok: false, problem: 'unreachable', origin }
  }
  const signedIn = SignedIn.safeParse(answer.body)
  if (!signedIn.success) {
    return { ok: false, ...refusal(answer, origin) }
  }
  const { user, pairingUrl } = signedIn.data
  const saved = await listEnvironments(userDataPath)
  const link = parseHostAccessLink(pairingUrl)
  const known = link.ok
    ? findEnvironmentWithHostKey(saved, link.value.pairing.publicKeyB64)
    : undefined
  const people = known && request.knownPeople?.[known.id]
  if (known && people?.length && !people.includes(user.id)) {
    const { id: environmentId, name } = known
    return { ok: false, problem: 'other-person', environmentId, name, accountCreated: joining }
  }
  const result = request.environmentId
    ? await verifyAndRepairRuntimeEnvironmentFromPairingCode(userDataPath, {
        selector: request.environmentId,
        pairingCode: pairingUrl
      })
    : await verifyAndAddRuntimeEnvironmentFromPairingCode(userDataPath, {
        name: defaultServerNameForAccessLink(pairingUrl, saved),
        pairingCode: pairingUrl,
        // Only somebody who typed this computer's own address means a server on it, or a tunnel to one.
        allowLoopback: classifyRemotePairingHostname(new URL(origin).hostname) === 'loopback'
      })
  if (!result.ok) {
    return { ok: false, problem: 'connection', failure: result, accountCreated: joining }
  }
  const updatedExisting = request.environmentId !== undefined || result.updatedExisting === true
  await publishVerifiedPairing(
    userDataPath,
    result,
    updatedExisting ? { invalidateTransport } : null
  )
  return {
    ok: true,
    environment: result.environment,
    origin,
    displayName: user.displayName,
    updatedExisting
  }
}

export function registerTeamAppSignIn(
  getUserDataPath: () => string,
  invalidateTransport: InvalidateTransport
): void {
  ipcMain.removeHandler('teamSignIn:signIn')
  ipcMain.handle('teamSignIn:signIn', (_event, request: unknown) =>
    signInToTeamServer(getUserDataPath(), Request.parse(request), invalidateTransport)
  )
}
