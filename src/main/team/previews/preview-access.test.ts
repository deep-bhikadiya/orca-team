// Who gets to see a running app, over a real listener as Orca's own: with and without a sign-in, from other
// pages, and after somebody lost the project.
import { createServer, request, type IncomingHttpHeaders, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { WebSocket, WebSocketServer } from 'ws'
import { signInTeam, type Person } from '../attribution/signed-in-team.test-support'
import { setActiveTeamDirectory, type TeamDirectory } from '../authz/team-directory'
import {
  setTeamPreviewSite,
  takeTeamUpgrades,
  withTeamHttpRoutes
} from '../http/team-http-registry'
import type { StoredPreview } from '../store/team-store-previews'
import type { TeamUser } from '../store/team-store-types'
import { previewAddress } from './preview-address'
import { PreviewApps } from './preview-apps'
import { PreviewGate } from './preview-gate'
import type { Listener } from './preview-listeners'
import { PreviewSite } from './preview-site'
import { TeamPreviews } from './team-previews'

const ACCOUNTS: Record<string, number> = { olivia: 20_001, sam: 20_002, mia: 20_003, ben: 20_004 }
const SHOP_CHATS = 30_001
const BANK_CHATS = 30_002
const FOLDERS: Record<string, string[]> = { shop: ['/work/shop'], bank: ['/work/bank'] }

let directory: TeamDirectory
let previews: TeamPreviews
let orcaPort: number
let appPort: number
let listeners: Listener[]
let folderOf: Record<number, string>
let seen: IncomingHttpHeaders[]
let signedOut: string[]
let servers: Server[]
const sockets: WebSocket[] = []

const portOf = (server: Server): number => (server.address() as AddressInfo).port
const listen = (server: Server): Promise<number> =>
  new Promise((resolve) => {
    servers.push(server)
    server.listen(0, '127.0.0.1', () => resolve(portOf(server)))
  })
const actor = (id: Person): TeamUser => ({
  id,
  role: 'member',
  displayName: id,
  email: `${id}@example.com`,
  gitName: null,
  gitEmail: null,
  status: 'active',
  hasPassword: true,
  createdAt: 0,
  updatedAt: 0,
  lastSignInAt: null
})
const viewer = (id: Person) => ({ userId: id, deviceId: `${id}-laptop` })
const hostOf = (url: string): string => new URL(url).host

function signIn(projects: Partial<Record<Person, readonly string[]>>): void {
  directory = signInTeam({ projects })
}

beforeEach(async () => {
  servers = []
  seen = []
  signedOut = []
  signIn({ mia: ['shop'], ben: ['bank'] })

  const app = createServer((asked, answer) => {
    seen.push(asked.headers)
    answer.setHeader('set-cookie', ['app=1; Domain=localhost; Path=/', 'orca-preview=stolen'])
    answer.setHeader('cache-control', 'public, max-age=60')
    answer.setHeader('location', `http://localhost:${appPort}/next?a=1`)
    answer.end(`the shop at ${asked.url}`)
  })
  new WebSocketServer({ server: app }).on('connection', (socket, asked) => {
    seen.push(asked.headers)
    socket.send('reload')
  })
  appPort = await listen(app)
  listeners = [{ host: '127.0.0.1', port: appPort, uid: ACCOUNTS.mia, inode: 7 }]
  folderOf = { 7: '/work/shop/web' }

  const orca = createServer(withTeamHttpRoutes((_, answer) => answer.end("Orca's own page")))
  const address = previewAddress(undefined, 'http://127.0.0.1:6768')
  if (!address) {
    throw new Error('no address')
  }
  const gate = new PreviewGate(address.secure)
  const apps = new PreviewApps({
    accounts: {
      accountOf: (id) => ACCOUNTS[id],
      projectOfAccount: (uid) => ({ [SHOP_CHATS]: 'shop', [BANK_CHATS]: 'bank' })[uid],
      openFolders: async (project) => FOLDERS[project] ?? []
    },
    listeners: async () => listeners,
    folders: async (_, inodes) => new Map(inodes.map((inode) => [inode, [folderOf[inode]]]))
  })
  const saved = new Map<string, StoredPreview>()
  previews = new TeamPreviews({
    store: {
      listPreviews: async () => [...saved.values()],
      savePreview: async (preview) => void saved.set(preview.id, preview),
      removePreview: async (id) => void saved.delete(id),
      appendAudit: async () => 0
    },
    directory: {
      activeUserIdsFor: (project) => directory.activeUserIdsFor(project),
      principalForDevice: (id) => directory.principalForDevice(id),
      user: (id) => directory.user(id),
      owner: () => directory.owner()
    },
    projectName: (project) => (project in FOLDERS ? project : null),
    isPaired: (device) => !signedOut.includes(device),
    address,
    apps,
    gate
  })
  const orcaUrl = 'http://127.0.0.1:6768/web-index.html'
  setTeamPreviewSite(new PreviewSite({ previews, address, orcaUrl, apps, gate }))
  const wss = new WebSocketServer({ server: orca })
  wss.on('connection', (socket) => socket.send("Orca's own socket"))
  takeTeamUpgrades(orca, wss)
  orcaPort = await listen(orca)
})

afterEach(async () => {
  sockets.splice(0).forEach((socket) => socket.terminate())
  for (const server of servers) {
    server.closeAllConnections()
    server.close()
  }
  setTeamPreviewSite(null)
  setActiveTeamDirectory(null)
})

type Answer = { status: number; headers: IncomingHttpHeaders; text: string }

function visit(url: string, headers: Record<string, string> = {}): Promise<Answer> {
  const { host, pathname, search } = new URL(url)
  return new Promise((resolve, reject) => {
    const asked = request(
      {
        host: '127.0.0.1',
        port: orcaPort,
        path: pathname + search,
        headers: { accept: 'text/html', ...headers, host }
      },
      (answer) => {
        let text = ''
        answer.on('data', (chunk) => (text += String(chunk)))
        answer.on('end', () =>
          resolve({ status: answer.statusCode ?? 0, headers: answer.headers, text })
        )
      }
    )
    asked.on('error', reject)
    asked.end()
  })
}

/** The first message, or how the connection was refused. */
function connect(
  host: string,
  headers: Record<string, string>
): Promise<{ first: string; socket: WebSocket }> {
  const socket = new WebSocket(`ws://127.0.0.1:${orcaPort}/live`, { headers: { ...headers, host } })
  sockets.push(socket)
  return new Promise((resolve) => {
    socket.on('message', (data) => resolve({ first: String(data), socket }))
    socket.on('error', (error) => resolve({ first: error.message, socket }))
  })
}

const closed = (socket: WebSocket): Promise<true> =>
  new Promise((resolve) => socket.once('close', () => resolve(true)))

/** Opens a preview as somebody does from Orca, and gives the cookie their browser then has. */
async function enter(id: Person, previewId: string): Promise<{ url: string; cookie: string }> {
  const url = await previews.open(viewer(id), previewId, '/')
  const { headers } = await visit(url)
  return { url, cookie: headers['set-cookie']?.[0].split(';')[0] ?? '' }
}

it('shows a project preview only to signed-in people who have the project', async () => {
  const { id, url } = await previews.start(actor('mia'), 'shop', appPort, 'project')

  const stranger = await visit(`${url}/cart?x=1`)
  expect(stranger.status).toBe(302)
  const signIn = new URL(stranger.headers.location ?? '')
  expect(signIn.origin + signIn.pathname).toBe('http://127.0.0.1:6768/web-index.html')
  expect(Object.fromEntries(signIn.searchParams)).toEqual({ preview: id, path: '/cart?x=1' })
  expect((await visit(url, { accept: '*/*' })).status).toBe(401)

  await expect(previews.open(viewer('ben'), id, '/')).rejects.toThrow('has ended')
  const mia = await enter('mia', id)
  expect((await visit(url, { cookie: mia.cookie })).text).toBe('the shop at /')
  // A ticket works once.
  expect((await visit(mia.url)).headers['set-cookie']).toBeUndefined()

  // The cookie of one preview is worth nothing at another.
  listeners.push({ host: '127.0.0.1', port: appPort, uid: BANK_CHATS, inode: 8 })
  const bank = await previews.start(actor('ben'), 'bank', appPort, 'project')
  expect((await visit(bank.url, { cookie: mia.cookie })).status).toBe(302)
  expect(seen).toHaveLength(1)
})

it('shows an everyone preview to whoever has the link, until that changes', async () => {
  const { id, url } = await previews.start(actor('mia'), 'shop', appPort, 'everyone')
  expect((await visit(url)).text).toBe('the shop at /')
  const { first, socket } = await connect(hostOf(url), { origin: url })
  expect(first).toBe('reload')

  const ended = closed(socket)
  await previews.setAudience(actor('mia'), 'shop', id, 'project')
  expect(await ended).toBe(true)
  expect((await visit(url)).status).toBe(302)

  await previews.stop(actor('mia'), 'shop', id)
  expect((await visit(url)).status).toBe(404)
})

it('ends open connections of someone who loses the project, and the previews they started', async () => {
  signIn({ mia: ['shop'], ben: ['shop'] })
  const { id, url } = await previews.start(actor('mia'), 'shop', appPort, 'project')
  const { cookie } = await enter('ben', id)
  const { first, socket } = await connect(hostOf(url), { origin: url, cookie })
  expect(first).toBe('reload')

  const ended = closed(socket)
  signIn({ mia: ['shop'] })
  previews.recheck()
  expect(await ended).toBe(true)
  expect((await visit(url, { cookie })).status).toBe(403)

  signIn({})
  expect((await visit(url, { cookie })).status).toBe(404)
  previews.recheck()
  signIn({ mia: ['shop'] })
  previews.recheck()
  expect((await visit(url, { cookie })).status).toBe(404)
})

it('asks for a new sign-in once the one that opened it has ended', async () => {
  const { id, url } = await previews.start(actor('mia'), 'shop', appPort, 'project')
  const { cookie } = await enter('mia', id)
  const { socket } = await connect(hostOf(url), { origin: url, cookie })

  const ended = closed(socket)
  signedOut = ['mia-laptop']
  previews.recheck()
  expect(await ended).toBe(true)
  expect((await visit(url, { cookie })).status).toBe(302)
})

it("keeps other pages out of a preview and a preview's pages out of Orca", async () => {
  const { id, url } = await previews.start(actor('mia'), 'shop', appPort, 'project')
  const { cookie } = await enter('mia', id)
  const other = 'http://p-other.localhost:6768'
  expect((await connect(hostOf(url), { origin: other, cookie })).first).toContain('403')
  expect((await connect(hostOf(url), { cookie })).first).toContain('403')
  const script = {
    'sec-fetch-site': 'same-site',
    'sec-fetch-mode': 'no-cors',
    'sec-fetch-dest': 'script'
  }
  expect((await visit(url, { ...script, cookie })).status).toBe(403)
  expect((await visit(url, { origin: other, cookie })).status).toBe(403)

  expect((await connect('127.0.0.1:6768', { origin: url })).first).toContain('403')
  expect((await connect('127.0.0.1:6768', {})).first).toBe("Orca's own socket")
  const own = await visit('http://127.0.0.1:6768/web-index.html')
  expect([own.text, own.headers['x-frame-options']]).toEqual(["Orca's own page", 'SAMEORIGIN'])
  // Also not under the address of a preview that never was.
  expect((await visit(`${other}/web-index.html`)).status).toBe(404)
})

it('tells the app nothing about the sign-in, and lets it set none', async () => {
  const { id, url } = await previews.start(actor('mia'), 'shop', appPort, 'project')
  const { cookie } = await enter('mia', id)
  const { headers } = await visit(`${url}/page`, {
    cookie: `theme=dark; ${cookie}; CF_Authorization=secret`,
    origin: url,
    referer: `${url}/before`,
    'cf-connecting-ip': '203.0.113.9',
    'x-forwarded-for': '203.0.113.9'
  })
  const app = `http://localhost:${appPort}`
  expect(seen).toEqual([
    {
      accept: 'text/html',
      cookie: 'theme=dark',
      host: `localhost:${appPort}`,
      origin: app,
      referer: `${app}/before`,
      connection: 'close'
    }
  ])
  expect(headers['set-cookie']).toEqual(['app=1; Path=/'])
  expect(headers.location).toBe(`${url}/next?a=1`)
  expect(headers['cache-control']).toBe('private, max-age=60')
  expect(headers['cdn-cache-control']).toBe('no-store')
})

it("never shows a teammate's app, another project's, or whatever took the port since", async () => {
  signIn({ mia: ['shop', 'bank'], ben: ['shop', 'bank'] })
  const start = (id: Person) => previews.start(actor(id), 'shop', appPort, 'everyone')
  await expect(start('ben')).rejects.toThrow('No app of yours')
  folderOf[7] = '/work/bank'
  await expect(start('mia')).rejects.toThrow('No app of yours')

  listeners = [{ host: '127.0.0.1', port: appPort, uid: SHOP_CHATS, inode: 9 }]
  const { url } = await start('mia')
  expect((await visit(url)).status).toBe(200)
  for (const [uid, inode] of [
    [BANK_CHATS, 10],
    [ACCOUNTS.ben, 11],
    [10_001, 12]
  ]) {
    listeners = [{ host: '127.0.0.1', port: appPort, uid, inode }]
    folderOf[inode] = '/work/shop'
    expect((await visit(url)).status, String(uid)).toBe(502)
  }
  expect(seen).toHaveLength(1)
})

it('takes only an address that leaves room for a name of its own', () => {
  const chosen = previewAddress('https://*-preview.example.com', 'https://team.example.com')
  expect(chosen?.urlOf('p-abc')).toBe('https://p-abc-preview.example.com')
  expect(chosen?.idOf('P-abc-preview.example.com:443')).toBe('p-abc')
  for (const host of ['team.example.com', 'p-a.b-preview.example.com', 'x-preview.example.com']) {
    expect(chosen?.idOf(host), host).toBeNull()
  }
  expect(previewAddress(undefined, 'https://team.example.com')).toBeNull()
  for (const wrong of ['https://example.com', 'https://a.*.com/x', '*.example.com', 'https://*']) {
    expect(() => previewAddress(wrong, 'https://team.example.com'), wrong).toThrow('must look like')
  }
  expect(() => previewAddress('https://*.example.com', 'https://p-team.example.com')).toThrow()
})
