// Orca Team: where agents that Orca runs itself get their account. Kept apart from what decides it, so
// the process code stays free of the rest of team mode.
import { ORCA_STRUCTURED_SESSION_ENV } from '../../../shared/agent-launch/environment/structured-session-marker'
import type { ProviderProcessLaunch } from '../../provider-process/provider-process-launch'
import { areTeamAccountsEnabled } from './account-launch'

type AsPerson = (launch: ProviderProcessLaunch, baseEnv: NodeJS.ProcessEnv) => ProviderProcessLaunch

let asPerson: AsPerson | null = null

/** Set once team mode knows its people. */
export function setProviderLaunchAccount(value: AsPerson | null): void {
  asPerson = value
}

export function providerLaunchAsPerson(
  launch: ProviderProcessLaunch,
  baseEnv: NodeJS.ProcessEnv
): ProviderProcessLaunch {
  if (!areTeamAccountsEnabled()) {
    return launch
  }
  if (!asPerson && launch.env?.[ORCA_STRUCTURED_SESSION_ENV]) {
    throw new Error('This could not be started: the server does not know whose account to use.')
  }
  return asPerson?.(launch, baseEnv) ?? launch
}
