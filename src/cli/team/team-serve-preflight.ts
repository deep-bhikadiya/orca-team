import {
  SERVICE_ACCOUNT_REFUSAL_EXIT_CODE,
  checkServiceAccountIsolation
} from './service-account-guard'
import { loadTeamProviderEnv } from './provider-env-file'

/** orca-team checks before `orca serve` starts; returns an exit code when serving must not start. */
export function runTeamServePreflight(env: NodeJS.ProcessEnv = process.env): number | null {
  const isolationRefusal = checkServiceAccountIsolation(env)
  const providerEnv = isolationRefusal ? null : loadTeamProviderEnv(env)
  const refusal = isolationRefusal ?? (providerEnv && !providerEnv.ok ? providerEnv.reason : null)
  if (!refusal) {
    return null
  }
  process.stderr.write(`orca serve: ${refusal}\n`)
  return SERVICE_ACCOUNT_REFUSAL_EXIT_CODE
}
