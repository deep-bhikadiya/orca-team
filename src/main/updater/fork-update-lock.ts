import { app } from 'electron'

/** True in every main-process bundle electron-vite builds from this fork (see electron.vite.config.ts).
 *  Such builds are unsigned and deployed by our own script, so the updater must never check, download
 *  or install stablyai/orca releases, for this app or for a paired client asking this host to update.
 *  Tests and other bundlers leave the constant undefined and keep stock behavior. */
export function isOrcaTeamForkBuild(): boolean {
  return typeof ORCA_TEAM_FORK_BUILD !== 'undefined' && ORCA_TEAM_FORK_BUILD === true
}

/** Stock gate (`app.isPackaged`) plus the fork lock: only a packaged non-fork build may self-update. */
export function canSelfUpdate(): boolean {
  return app.isPackaged && !isOrcaTeamForkBuild()
}
