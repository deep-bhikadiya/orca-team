import { expect, it } from 'vitest'
import { isNewerTeamRelease } from './team-release'

it.each([
  { latest: '0.1.10', app: '1.4.307-orcateam.orca-team-v0.1.9', newer: true },
  { latest: '0.1.9', app: '1.4.307-orcateam.orca-team-v0.1.10', newer: false },
  { latest: '0.1.10', app: '1.4.307-orcateam.orca-team-v0.1.10', newer: false },
  // Orca's own number says nothing about the team release.
  { latest: '0.2.0', app: '1.5.0-rc.1.orcateam.orca-team-v0.1.10', newer: true },
  // Nobody knows what is in a test build, so it must not call itself up to date.
  { latest: '0.1.10', app: '1.4.307-orcateam.manual-0a1b2c3', newer: true }
])('$app is told about $latest: $newer', ({ latest, app, newer }) => {
  expect(isNewerTeamRelease(latest, app)).toBe(newer)
})
