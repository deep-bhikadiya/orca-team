// Orca Team: whose account a one-time pairing link signs in to. Anyone can make one for their own account on a
// server that others use too, so the app asks this before it saves a link that was opened outside Orca.
import { ipcMain } from 'electron'
import { z } from 'zod'
import { pairedRuntimeConnectionFromOffer } from '../../shared/remote-runtime/pairing/paired-runtime-connection'
import { parseHostAccessLink } from '../../shared/remote-runtime/pairing/remote-pairing-address'
import { ELECTRON_REMOTE_RUNTIME_CLIENT_CAPABILITIES } from '../../shared/remote-runtime/protocol/electron-remote-runtime-client-capabilities'
import { sendRemoteRuntimeRequestOnSocket } from '../../shared/remote-runtime/requests/remote-runtime-request-socket'
import { lazyZodSchema } from '../../shared/schema/lazy-zod-schema'
import type { PairingLinkAccount } from '../../shared/team/pairing-link-account'
import { classifyPairingVerificationError } from '../ipc/runtime-environments/pairing/runtime-environment-pairing-verification'
import { TEAM_MODE_OFF } from './admin/team-runtime'

const Me = lazyZodSchema(() => z.object({ user: z.object({ email: z.string() }) }))

/** Neither saves the link nor uses it up. Only a server that says it has no accounts gives a null email. */
export async function pairingLinkAccount(pairingCode: string): Promise<PairingLinkAccount> {
  const parsed = parseHostAccessLink(pairingCode)
  if (!parsed.ok) {
    return { ok: false, kind: 'access-link-invalid', message: parsed.message }
  }
  const { pairing, displayEndpoint } = parsed.value
  try {
    const answer = await sendRemoteRuntimeRequestOnSocket<unknown>(
      pairedRuntimeConnectionFromOffer(pairing),
      'team.me',
      undefined,
      15_000,
      undefined,
      undefined,
      undefined,
      ELECTRON_REMOTE_RUNTIME_CLIENT_CAPABILITIES
    )
    if (answer.ok) {
      return { ok: true, email: Me.parse(answer.result).user.email }
    }
    const { code, message } = answer.error
    return code === 'method_not_found' || message === TEAM_MODE_OFF
      ? { ok: true, email: null }
      : { ok: false, kind: 'connection-interrupted', message }
  } catch (error) {
    return classifyPairingVerificationError(error, displayEndpoint)
  }
}

export function registerPairingLinkAccount(): void {
  ipcMain.removeHandler('teamPairingLink:account')
  ipcMain.handle('teamPairingLink:account', (_event, pairingCode: string) =>
    pairingLinkAccount(pairingCode)
  )
}
