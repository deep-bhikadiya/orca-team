// Orca Team: turns on the team layer for `orca serve` when ORCA_TEAM_MODE=1. Off, nothing changes.
import type { OrcaRuntimeRpcServer } from '../runtime/rpc/server/runtime-rpc'
import { TeamSignInService, type TeamOfferMinter } from './auth/team-sign-in'
import { createTeamHttpRoutes } from './http/team-http-routes'
import { setTeamHttpHandler } from './http/team-http-registry'
import { TeamStoreWorkerClient } from './store/team-store-client'
import { join } from 'node:path'

export const TEAM_MODE_ENV = 'ORCA_TEAM_MODE'
/** The address members reach this server at, e.g. https://code.sedani.digital. */
export const TEAM_PUBLIC_ADDRESS_ENV = 'ORCA_TEAM_PUBLIC_ADDRESS'

export function isTeamModeEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env[TEAM_MODE_ENV] === '1'
}

let teamStoreClient: TeamStoreWorkerClient | null = null

export function teamStoreWorkerClient(): TeamStoreWorkerClient {
  teamStoreClient ??= new TeamStoreWorkerClient()
  return teamStoreClient
}

export function startOrcaTeamMode(
  rpc: Pick<OrcaRuntimeRpcServer, 'createPairingOffer'>,
  userDataPath: string,
  pairingAddress: string | null,
  env: NodeJS.ProcessEnv = process.env
): boolean {
  if (!isTeamModeEnabled(env)) {
    return false
  }
  const address = env[TEAM_PUBLIC_ADDRESS_ENV]?.trim() || pairingAddress
  if (!address) {
    console.warn(
      `[team] ${TEAM_PUBLIC_ADDRESS_ENV} is not set; sign-in links will use this host's own address.`
    )
  }
  const mintOffer: TeamOfferMinter = ({ name, offerTtlMs }) => {
    const offer = rpc.createPairingOffer({ address: address ?? null, name, offerTtlMs })
    if (!offer.available) {
      console.warn('[team] sign-in could not mint a pairing offer:', offer)
      return null
    }
    return {
      deviceId: offer.deviceId,
      pairingUrl: offer.pairingUrl,
      webClientUrl: offer.webClientUrl,
      offerExpiresAt: offer.offerExpiresAt
    }
  }
  const store = teamStoreWorkerClient().store(join(userDataPath, 'orca-team', 'team.db'))
  setTeamHttpHandler(createTeamHttpRoutes(new TeamSignInService(store, mintOffer)))
  return true
}
