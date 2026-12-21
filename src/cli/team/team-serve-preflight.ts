import {
  SERVICE_ACCOUNT_REFUSAL_EXIT_CODE,
  checkServiceAccountIsolation
} from './service-account-guard'

/** orca-team checks before `orca serve` starts; returns an exit code when serving must not start. */
export function runTeamServePreflight(env: NodeJS.ProcessEnv = process.env): number | null {
  const refusal = checkServiceAccountIsolation(env)
  if (!refusal) {
    return null
  }
  process.stderr.write(`orca serve: ${refusal}\n`)
  return SERVICE_ACCOUNT_REFUSAL_EXIT_CODE
}
