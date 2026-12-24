// Orca Team's own journeys: a real team server, people signed in to it, and the browser client.
// Run by .github/workflows/orca-team-e2e.yml, which builds what they need.
import '../config/scripts/test-runtime/environment/inherited-git-env-setup'
import { defineConfig } from '@stablyai/playwright-test'

/** Set when the server is the Docker container, with separate accounts, instead of a plain `orcad`. */
const inContainer = Boolean(process.env.ORCA_TEAM_E2E_CONTAINER)

export default defineConfig({
  testDir: './orca-team-e2e',
  testMatch: '**/*.spec.ts',
  // What needs the container's separate accounts carries @accounts.
  ...(inContainer ? {} : { grepInvert: /@accounts/ }),
  captureGitInfo: { commit: false, diff: false },
  timeout: 180_000,
  expect: { timeout: 30_000 },
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  // A leak that shows only now and then is still a leak.
  retries: 0,
  reporter: 'list',
  use: { locale: 'en-US', trace: 'retain-on-failure', screenshot: 'only-on-failure' }
})
