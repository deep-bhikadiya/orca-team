export const TEAM_MODE_ENV = 'ORCA_TEAM_MODE'

export function isTeamModeEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env[TEAM_MODE_ENV] === '1'
}
