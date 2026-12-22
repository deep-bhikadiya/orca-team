/** True in every bundle this fork builds: electron-vite's (electron.vite.config.ts) and orcad's
 *  (orcad-entry-build.mjs). Tests and other bundlers leave the constant undefined and keep stock behavior. */
export function isOrcaTeamForkBuild(): boolean {
  return typeof ORCA_TEAM_FORK_BUILD !== 'undefined' && ORCA_TEAM_FORK_BUILD === true
}
