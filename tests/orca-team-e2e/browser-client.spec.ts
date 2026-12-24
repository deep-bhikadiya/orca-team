// The browser client as the owner and as a member: the parts of the team that people can see and click.
import { randomBytes } from 'node:crypto'
import { expect, test, type Browser, type Locator, type Page } from '@stablyai/playwright-test'
import {
  addProject,
  browserAddress,
  inviteLink,
  joinTeam,
  signInOwner,
  type Person,
  type Project
} from './people-and-server/team-people'
import { startTeamServer, type TeamServer } from './people-and-server/team-server'

let server: TeamServer
let owner: Person
let mia: Person
let alpha: Project
let beta: Project

test.describe.configure({ mode: 'serial' })

test.beforeAll(async () => {
  server = await startTeamServer()
})

test.afterAll(async () => {
  for (const person of [owner, mia]) {
    person?.close()
  }
  await server?.dispose()
})

/** Each person has their own browser: the sign-in is kept in its storage. */
async function newBrowser(browser: Browser): Promise<Page> {
  const page = await (await browser.newContext()).newPage()
  // The notice about connecting GitHub stays until it's dismissed and covers buttons.
  await page.addInitScript(() => {
    const seen = Storage.prototype.getItem
    Storage.prototype.getItem = function (key: string) {
      return key.startsWith('orca.team.githubNoticeSeen.') ? '1' : seen.call(this, key)
    }
  })
  // Orca shows a new person tips at a moment of its own choosing.
  const tip = page.getByRole('dialog').filter({ has: page.getByText('Tip', { exact: true }) })
  await page.addLocatorHandler(tip, () => tip.getByRole('button', { name: 'Close' }).click())
  return page
}

const projectHeader = (page: Page, project: Project): ReturnType<Page['locator']> =>
  page.locator(`[data-repo-header-id="${project.id}"]`)

const settingsPage = (page: Page, name: string): ReturnType<Page['getByRole']> =>
  page.getByRole('button', { name, exact: true })

/** Opens a page of Settings and checks it. Again if needed: a tip that opens in between closes Settings. */
async function checkSettings(
  page: Page,
  name: string,
  section: string,
  check: (section: Locator) => Promise<void>
): Promise<void> {
  await expect(async () => {
    if (!(await settingsPage(page, name).isVisible())) {
      const item = page.getByRole('menuitem', { name: 'Settings', exact: true })
      if (!(await item.isVisible())) {
        await settingsPage(page, 'Settings').first().click({ timeout: 5000 })
      }
      await item.click({ timeout: 5000 })
    }
    await settingsPage(page, name).click({ timeout: 5000 })
    await check(page.locator(`[data-settings-section="${section}"]`))
  }).toPass({ timeout: 60_000 })
}

test('a new server leads to its setup, and afterwards to sign-in', async ({ page }) => {
  const container = Boolean(process.env.ORCA_TEAM_E2E_CONTAINER)
  if (!container) {
    await page.goto(server.url)
    await expect(page.locator('body[data-page="setup"]')).toBeVisible()
  }
  owner = await signInOwner(server)
  await page.goto(server.url)
  await expect(page.locator('body[data-page="sign-in"]')).toBeVisible()
  await page.locator('#email').fill(server.owner.email)
  await page.locator('#password').fill('not-the-password')
  await page.locator('#submit').click()
  await expect(page.locator('#error')).not.toBeEmpty()

  mia = await joinTeam(server, owner, 'Mia')
  alpha = await addProject(server, owner, 'alpha', [mia])
  beta = await addProject(server, owner, 'beta', [])
  await page.locator('#password').fill(server.owner.password)
  await page.locator('#submit').click()
  await expect(projectHeader(page, alpha)).toBeVisible({ timeout: 60_000 })
  await expect(projectHeader(page, beta)).toBeVisible()
})

test('someone joins with an invite link', async ({ browser }) => {
  const page = await newBrowser(browser)
  const email = `sam-${randomBytes(3).toString('hex')}@example.com`
  await page.goto(await inviteLink(owner, email))
  await page.locator('#displayName').fill('Sam')
  await page.locator('#email').fill(email)
  await page.locator('#password').fill(randomBytes(12).toString('hex'))
  await page.locator('#submit').click()
  await checkSettings(page, 'Your account', 'team-account', async (account) => {
    await expect(account.getByText(email, { exact: true })).toBeVisible({ timeout: 5000 })
  })
  await page.context().close()
})

test('the owner has the Team page, a member does not', async ({ browser }) => {
  const ownersPage = await newBrowser(browser)
  await ownersPage.goto(await browserAddress(server, server.owner))
  await expect(projectHeader(ownersPage, alpha)).toBeVisible({ timeout: 60_000 })
  await checkSettings(ownersPage, 'Team', 'team', async (team) => {
    await expect(team.getByText(mia.email, { exact: true })).toBeVisible({ timeout: 5000 })
    await expect(team.getByRole('button', { name: 'Invite', exact: true })).toBeVisible()
  })

  const miasPage = await newBrowser(browser)
  await miasPage.goto(await browserAddress(server, mia))
  await expect(projectHeader(miasPage, alpha)).toBeVisible({ timeout: 60_000 })
  await expect(projectHeader(miasPage, beta)).toHaveCount(0)
  await expect(async () => {
    const logOut = miasPage.getByRole('menuitem', { name: /^Log out/ })
    if (!(await logOut.isVisible())) {
      await settingsPage(miasPage, 'Settings').first().click({ timeout: 5000 })
    }
    await expect(logOut).toBeVisible({ timeout: 2000 })
  }).toPass({ timeout: 60_000 })
  await checkSettings(miasPage, 'Your account', 'team-account', async (account) => {
    await expect(account.getByText(mia.email, { exact: true })).toBeVisible({ timeout: 5000 })
    await expect(account.getByRole('button', { name: 'Log out' })).toBeVisible()
    await expect(settingsPage(miasPage, 'Team')).toHaveCount(0)
  })

  // The page says why she is out, instead of offering Orca's own pairing form.
  await owner.call('team.members.setStatus', { userId: mia.id, status: 'suspended' })
  await expect(miasPage.getByRole('heading', { name: 'Your account is suspended' })).toBeVisible({
    timeout: 60_000
  })
  await owner.call('team.members.setStatus', { userId: mia.id, status: 'active' })
  await ownersPage.context().close()
  await miasPage.context().close()
})
