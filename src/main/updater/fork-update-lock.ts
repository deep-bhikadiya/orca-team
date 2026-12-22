import { app } from 'electron'
import { isOrcaTeamForkBuild } from '../../shared/team/fork-build'

// Fork builds are unsigned and deployed by our own script, so the updater must never check, download
// or install stablyai/orca releases, for this app or for a paired client asking this host to update.
export { isOrcaTeamForkBuild }

/** Stock gate (`app.isPackaged`) plus the fork lock: only a packaged non-fork build may self-update. */
export function canSelfUpdate(): boolean {
  return app.isPackaged && !isOrcaTeamForkBuild()
}
