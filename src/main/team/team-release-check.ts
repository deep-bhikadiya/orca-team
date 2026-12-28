import { requestReleaseHead } from '../updater/releases/updater-release-readiness'
import {
  isNewerTeamRelease,
  ORCA_TEAM_RELEASES_URL,
  teamReleaseOnPage,
  teamReleasePage
} from '../../shared/team/team-release'
import type { UpdateStatus } from '../../shared/updater/update-status-types'
import { updaterCodedMessage } from '../../shared/updater/updater-failure-copy'

const LATEST = `${ORCA_TEAM_RELEASES_URL}/latest`

/** GitHub answers with the address of the latest release. The request has no sign-in and names nobody. */
async function latestTeamRelease(): Promise<string | null> {
  const answer = await requestReleaseHead(LATEST)
  return answer?.redirectUrl
    ? teamReleaseOnPage(new URL(answer.redirectUrl, LATEST).toString())
    : null
}

/** What "Check for updates" says in this fork: a release page to open, and nothing to download. */
export async function checkForTeamRelease(appVersion: string): Promise<UpdateStatus> {
  const latest = await latestTeamRelease().catch(() => null)
  if (!latest) {
    // Without an answer nobody knows, so it must not say "up to date".
    return {
      state: 'error',
      ...updaterCodedMessage('updateServerUnreachable'),
      userInitiated: true
    }
  }
  return isNewerTeamRelease(latest, appVersion)
    ? {
        state: 'available',
        version: latest,
        releaseUrl: teamReleasePage(latest),
        changelog: null,
        externallyManaged: true
      }
    : { state: 'not-available', userInitiated: true }
}
