// Orca Team: "Check for updates" names the newest release of this fork, and people install it from its page.
import { ORCA_TEAM_RELEASES_URL, teamReleaseOnPage } from '../../../../shared/team/team-release'
import type { UpdateStatus } from '../../../../shared/updater/update-status-types'
import { getReleaseNotesUrlForVersion as stockReleaseNotesUrl } from '../../../../shared/updater/release-channel'

/** True in the app this fork builds. Tests leave the constant undefined and keep stock behavior. */
export function isOrcaTeamForkBuild(): boolean {
  return typeof ORCA_TEAM_FORK_BUILD !== 'undefined' && ORCA_TEAM_FORK_BUILD === true
}

/** "Orca Team v0.1.16" if this update is a release of this fork. */
export function teamReleaseName(status: UpdateStatus): string | null {
  const version =
    status.state === 'available' && status.releaseUrl ? teamReleaseOnPage(status.releaseUrl) : null
  return version && `Orca Team v${version}`
}

/** Stock Orca's pages have its installers, so this fork links to its own releases. */
export function getReleaseNotesUrlForVersion(version: string | null): string {
  return isOrcaTeamForkBuild() ? ORCA_TEAM_RELEASES_URL : stockReleaseNotesUrl(version)
}
