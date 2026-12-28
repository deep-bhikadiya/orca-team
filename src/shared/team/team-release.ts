// Orca Team: this fork's own releases. The app never installs one, it only says that there is a newer one.
import { compareAppVersions } from '../app-lifecycle/identity/app-version'
import { ORCA_TEAM_REPOSITORY_URL } from './repository-url'

export const ORCA_TEAM_RELEASES_URL = `${ORCA_TEAM_REPOSITORY_URL}/releases`

const PAGE = `${ORCA_TEAM_RELEASES_URL}/tag/orca-team-v`

export function teamReleasePage(version: string): string {
  return `${PAGE}${version}`
}

/** "0.1.15" for the page of the release orca-team-v0.1.15; null for any other address. */
export function teamReleaseOnPage(url: string): string | null {
  const version = url.startsWith(PAGE) ? url.slice(PAGE.length) : ''
  return /^\d+\.\d+\.\d+$/.test(version) ? version : null
}

/** A test build doesn't say which release it comes after, so it is always shown the latest one. */
export function isNewerTeamRelease(latest: string, appVersion: string): boolean {
  const running = appVersion.match(/orcateam\.orca-team-v(\d+\.\d+\.\d+)$/)?.[1]
  return !running || compareAppVersions(latest, running) > 0
}
