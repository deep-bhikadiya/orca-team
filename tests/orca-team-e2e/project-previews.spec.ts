// A member shows an app that runs in their project in a browser tab, and chooses who sees it. These tests
// need the Docker image: whose an app is comes from the account it runs under.
import { request as httpRequest } from 'node:http'
import { expect, test, type Page } from '@stablyai/playwright-test'
import { say, startChat } from './people-and-server/team-chat'
import {
  addProject,
  browserAddress,
  joinTeam,
  revokeProject,
  signInOwner,
  type Person,
  type Project
} from './people-and-server/team-people'
import { openTerminal, runInTerminal } from './people-and-server/team-terminal'
import { secretOf, startTeamServer, type TeamServer } from './people-and-server/team-server'

type Preview = { id: string; url: string; port: number; audience: string; isRunning: boolean }
type Previews = { apps: { port: number; startedBy: string }[]; previews: Preview[] }

// New ones each time: what people start here runs on after the test.
const MIAS_PORT = 20_000 + Math.floor(Math.random() * 10_000)
const BENS_PORT = MIAS_PORT + 1
const CHATS_PORT = MIAS_PORT + 2
const AGENTS_PORT = MIAS_PORT + 3
const TERMINALS_PORT = MIAS_PORT + 4
/** Serves the project's folder, so that a page of it shows the project's secret. */
const serve = (port: number): string =>
  `nohup setsid python3 -m http.server ${port} --bind 127.0.0.1 >/dev/null 2>&1 </dev/null & sleep 1`

let server: TeamServer
let owner: Person
let mia: Person
let ben: Person
let sam: Person
let alpha: Project
let beta: Project

const listed = (person: Person, { id: projectId }: Project): Promise<Previews> =>
  person.call('team.previews.list', { projectId })
const portsOf = async (person: Person, project: Project): Promise<number[]> =>
  (await listed(person, project)).apps.map(({ port }) => port)

/** What someone without a sign-in gets at a preview's address. Not every computer finds *.localhost names. */
function visit(url: string, path: string): Promise<{ status: number; body: string }> {
  const { host, port } = new URL(url)
  return new Promise((resolve, reject) => {
    httpRequest({ host: '127.0.0.1', port, path, headers: { host } }, (response) => {
      let body = ''
      response.setEncoding('utf8')
      response.on('data', (chunk: string) => (body += chunk))
      response.on('end', () => resolve({ status: response.statusCode ?? 0, body }))
      // Without this, an answer that the server cuts off would never settle.
      response.on('error', reject)
    })
      .on('error', reject)
      .end()
  })
}

async function openOrca(page: Page, person: Person): Promise<void> {
  await page.addInitScript(() => {
    const seen = Storage.prototype.getItem
    Storage.prototype.getItem = function (key: string) {
      return key.startsWith('orca.team.githubNoticeSeen.') ? '1' : seen.call(this, key)
    }
  })
  const tip = page.getByRole('dialog').filter({ has: page.getByText('Tip', { exact: true }) })
  await page.addLocatorHandler(tip, () => tip.getByRole('button', { name: 'Close' }).click())
  await page.goto(await browserAddress(server, person))
}

test.describe.configure({ mode: 'serial' })
test.describe('@accounts', () => {
  test.beforeAll(async () => {
    server = await startTeamServer()
    owner = await signInOwner(server)
    mia = await joinTeam(server, owner, 'Mia')
    ben = await joinTeam(server, owner, 'Ben')
    sam = await joinTeam(server, owner, 'Sam')
    alpha = await addProject(server, owner, 'alpha', [mia, ben])
    beta = await addProject(server, owner, 'beta', [mia])
    await runInTerminal(mia, await openTerminal(mia, alpha), serve(MIAS_PORT))
    await runInTerminal(ben, await openTerminal(ben, alpha), serve(BENS_PORT))
  })

  test.afterAll(async () => {
    for (const person of [owner, mia, ben, sam]) {
      person?.close()
    }
    await server?.dispose()
  })

  test('only their own apps and those of its chats are offered for a project', async () => {
    const chat = await startChat(mia, alpha)
    await say(mia, chat, `RUN: ${serve(CHATS_PORT)}; echo started`, /^DONE [^]*started/)
    await expect.poll(() => portsOf(mia, alpha)).toEqual([MIAS_PORT, CHATS_PORT])
    expect(await portsOf(ben, alpha)).toEqual([BENS_PORT, CHATS_PORT])
    // Her app runs in the other project's folder.
    expect(await portsOf(mia, beta)).toEqual([])
    const bens = { projectId: alpha.id, port: BENS_PORT, audience: 'everyone' }
    expect(await mia.refusal('team.previews.start', bens)).toContain('No app of yours')
    expect(await sam.refusal('team.previews.list', { projectId: alpha.id })).toContain(
      'that project'
    )
  })

  test('a member opens a preview from the project menu and others follow its link', async ({
    browser
  }) => {
    const miasBrowser = await browser.newContext()
    const page = await miasBrowser.newPage()
    await openOrca(page, mia)
    const header = page.locator(`[data-repo-header-id="${alpha.id}"]`)
    await expect(header).toBeVisible({ timeout: 60_000 })
    await expect(async () => {
      await header.click({ button: 'right', timeout: 5000 })
      await page.getByRole('menuitem', { name: 'Preview App' }).click({ timeout: 5000 })
    }).toPass({ timeout: 60_000 })
    const dialog = page.getByRole('dialog', { name: `Previews of ${alpha.name}` })
    await expect(dialog.getByRole('radio', { name: 'People with this project' })).toBeChecked()
    const opened = page.waitForEvent('popup')
    await dialog.getByRole('button', { name: 'Open Preview' }).click()
    const app = await opened
    await app.getByRole('link', { name: 'notes.txt' }).click()
    await expect(app.getByText(secretOf(alpha.name))).toBeVisible()

    const [{ id, url }] = (await listed(mia, alpha)).previews
    const old = `${id}.localhost`
    expect(new URL(url).hostname).toBe(old.replace('preview', `${alpha.name}-mia`))

    // Ben has the project but no sign-in in this browser yet, and a link from before it had names.
    const bensBrowser = await browser.newContext()
    const bensPage = await bensBrowser.newPage()
    await bensPage.goto(`${url.replace(new URL(url).hostname, old)}/notes.txt`)
    await bensPage.locator('#email').fill(ben.email)
    await bensPage.locator('#password').fill(ben.password)
    await bensPage.locator('#submit').click()
    await expect(bensPage.getByText(secretOf(alpha.name))).toBeVisible({ timeout: 60_000 })
    expect(bensPage.url()).toBe(`${url}/notes.txt`)

    // Sam is signed in but doesn't have the project.
    const samsBrowser = await browser.newContext()
    const samsPage = await samsBrowser.newPage()
    await openOrca(samsPage, sam)
    await samsPage.goto(`${url}/notes.txt`)
    await expect(samsPage.getByText("Can't open this preview")).toBeVisible({ timeout: 60_000 })

    // It closes for Ben, in the page he has open too, once the project is taken from him.
    await revokeProject(owner, ben, alpha.id)
    await expect(async () => {
      await bensPage.goto(`${url}/notes.txt`)
      await expect(bensPage.getByText(secretOf(alpha.name))).toHaveCount(0, { timeout: 2000 })
    }).toPass({ timeout: 30_000 })
    await Promise.all([miasBrowser, bensBrowser, samsBrowser].map((context) => context.close()))
  })

  test('an agent starts an app and gives its link, which stays the same', async () => {
    const app = (port: number): string => `python3 -m http.server ${port} --bind 127.0.0.1`
    const previewOf = async (port: number): Promise<Preview | undefined> =>
      (await listed(mia, alpha)).previews.find((preview) => preview.port === port)
    const chat = await startChat(mia, alpha)
    const link = new RegExp(
      `^DONE [^]*(http://${alpha.name}-mia-[a-z2-7]{10}-${AGENTS_PORT}\\.localhost:\\d+)`
    )
    const said = await say(mia, chat, `RUN: orca-preview -- ${app(AGENTS_PORT)}`, link)
    const url = said.map((text) => link.exec(text)?.[1]).find(Boolean) ?? ''
    expect(await previewOf(AGENTS_PORT)).toMatchObject({
      url,
      audience: 'project',
      isRunning: true
    })
    expect((await visit(url, '/notes.txt')).status).toBe(401)
    // Customers get this one, so it doesn't say who she is.
    await say(
      mia,
      chat,
      `RUN: orca-preview --everyone ${AGENTS_PORT}`,
      new RegExp(`^DONE [^]*${url.replace('-mia-', '-')}[^]*without a sign-in`)
    )
    expect((await visit(url, '/notes.txt')).body).toContain(secretOf(alpha.name))

    // The app ends with its preview. Opened again, only the link is as before.
    await say(mia, chat, `RUN: orca-preview stop ${AGENTS_PORT}; echo over`, /^DONE [^]*over/)
    await expect.poll(() => portsOf(mia, alpha)).not.toContain(AGENTS_PORT)
    await say(
      mia,
      chat,
      `RUN: orca-preview -- ${app(AGENTS_PORT)}; echo again`,
      /^DONE Preview link[^]*again/
    )
    expect(await previewOf(AGENTS_PORT)).toMatchObject({ url, audience: 'project' })

    // In a terminal it is her own app, and another one of the project beside it.
    const terminal = await openTerminal(mia, alpha)
    await runInTerminal(mia, terminal, `orca-preview -- ${app(TERMINALS_PORT)}`)
    const own = await previewOf(TERMINALS_PORT)
    expect(own?.url).toBe(url.replace(String(AGENTS_PORT), String(TERMINALS_PORT)))
    expect(await portsOf(mia, alpha)).toEqual(expect.arrayContaining([AGENTS_PORT, TERMINALS_PORT]))
    // The agent writes for her, but every chat of the project could say so.
    await say(
      mia,
      chat,
      `RUN: orca-preview --everyone ${TERMINALS_PORT} 2>&1; orca-preview stop ${TERMINALS_PORT} 2>&1; echo tried`,
      /^DONE No app that this project's chats started[^]*Only whoever started[^]*tried/
    )
    expect(await previewOf(TERMINALS_PORT)).toMatchObject({ audience: 'project', isRunning: true })
    for (const port of [AGENTS_PORT, TERMINALS_PORT]) {
      const previewId = (await previewOf(port))?.id
      await mia.call('team.previews.stop', { projectId: alpha.id, previewId })
    }
    await expect.poll(() => portsOf(mia, alpha)).not.toContain(TERMINALS_PORT)
  })

  test('without a sign-in it opens only for "Everyone", and not after its end', async () => {
    const [{ id, url }] = (await listed(mia, alpha)).previews
    const closed = await visit(url, '/notes.txt')
    expect(closed.status).toBe(401)
    expect(closed.body).not.toContain(alpha.name)

    const preview = { projectId: alpha.id, previewId: id }
    await mia.call('team.previews.setAudience', { ...preview, audience: 'everyone' })
    expect(await visit(url, '/notes.txt')).toEqual({
      status: 200,
      body: `${secretOf(alpha.name)}\n`
    })

    // The same link after a restart, once her app runs again.
    await server.restart()
    // Her project's folder opens only after everyone's home is ready.
    await expect
      .poll(() => openTerminal(mia, alpha).then(() => 'opened', String), { timeout: 90_000 })
      .toBe('opened')
    await runInTerminal(mia, await openTerminal(mia, alpha), serve(MIAS_PORT))
    await expect
      .poll(async () => (await visit(url, '/notes.txt')).status, { timeout: 30_000 })
      .toBe(200)

    await revokeProject(owner, mia, alpha.id)
    // One that the app was already answering when her access ended is cut off.
    await expect.poll(() => visit(url, '/notes.txt').then(({ status }) => status, String)).toBe(404)
  })
})
