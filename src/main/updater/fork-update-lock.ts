import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { app } from 'electron'

/** orca-team fork: shipped beside the app resources by config/electron-builder.config.cjs (mac.extraResources). */
export const ORCA_TEAM_FORK_BUILD_MARKER = 'orca-team-fork-build.json'

let forkBuild: boolean | undefined

/** True for a packaged orca-team build. Such builds are unsigned and deployed by our own script, so the
 *  updater must never check, download or install stablyai/orca releases, for this app or for a paired
 *  client asking this host to update. Dev runs and tests have no marker and keep stock behavior. */
export function isOrcaTeamForkBuild(): boolean {
  if (forkBuild === undefined) {
    const resourcesPath = typeof process.resourcesPath === 'string' ? process.resourcesPath : ''
    forkBuild =
      app.isPackaged &&
      resourcesPath.length > 0 &&
      existsSync(join(resourcesPath, ORCA_TEAM_FORK_BUILD_MARKER))
  }
  return forkBuild
}

/** Stock gate (`app.isPackaged`) plus the fork lock: only a packaged non-fork build may self-update. */
export function canSelfUpdate(): boolean {
  return app.isPackaged && !isOrcaTeamForkBuild()
}
