// Who gets to see a running app, over a real listener as Orca's own: with and without a sign-in, from other
// pages, and after somebody lost the project.
import { createServer, request, Server, type IncomingHttpHeaders } from 'node:http'
import {
  connect as dial,
  createServer as createRawServer,
  type Server as RawServer,
  type Socket
} from 'node:net'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { WebSocket, WebSocketServer } from 'ws'
import { signInTeam, type Person } from '../attribution/signed-in-team.test-support'
import { TeamDirectory, setActiveTeamDirectory } from '../authz/team-directory'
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
/** Of apps that the server itself runs. */
let commandOf: Record<number, string>
let seen: IncomingHttpHeaders[]
let signedOut: string[]
let uncounted: Socket[]
let restart: () => void
let saved: Map<string, StoredPreview>
let servers: RawServer[]
const sockets: WebSocket[] = []

const portOf = (server: RawServer): number => {
  const address = server.address()
  return address && typeof address === 'object' ? address.port : 0
}
const listen = (server: RawServer): Promise<number> =>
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
  uncounted = []
  signIn({ mia: ['shop'], ben: ['bank'] })

  const app = createServer((asked, answer) => {
    seen.push(asked.headers)
    answer.setHeader('set-cookie', ['app=1; Domain=localhost; Path=/', 'orca-preview=stolen'])
    answer.setHeader('cache-control', 'public, max-age=60')
    answer.setHeader('cloudflare-cdn-cache-control', 'max-age=60')
    answer.setHeader('x-accel-expires', '60')
    answer.setHeader('clear-site-data', '"*"')
    answer.setHeader('location', `http://localhost:${appPort}/next?a=1`)
    answer.end(`the shop at ${asked.url}`)
  })
  new WebSocketServer({ server: app }).on('connection', (socket, asked) => {
    seen.push(asked.headers)
    socket.send('reload')
  })
  appPort = await listen(app)
  listeners = [{ host: '127.0.0.1', port: appPort, uid: ACCOUNTS.mia, inode: 7 }]
  folderOf = { 7: '/work/shop/web', 8: '/work/bank', 9: '/work/shop' }
  commandOf = {}

  const orca = createServer(withTeamHttpRoutes((_, answer) => answer.end("Orca's own page")))
  const address = previewAddress(undefined, 'http://127.0.0.1:6768')
  if (!address) {
    throw new Error('no address')
  }
  const gate = new PreviewGate(address.secure)
  const apps = new PreviewApps({
    accounts: {
      accountOf: (id) => ACCOUNTS[id],
      accountOfProject: (project) => ({ shop: SHOP_CHATS, bank: BANK_CHATS })[project],
      openFolders: async (project) => FOLDERS[project] ?? []
    },
    listeners: async () => listeners,
    holders: async (_, inodes) =>
      new Map(
        inodes.map((inode) => [
          inode,
          { folders: [folderOf[inode]], commandHash: commandOf[inode] ?? null }
        ])
      )
  })
  saved = new Map()
  const codes = new Map<string, string>()
  restart = () => {
    previews = new TeamPreviews({
      store: {
        listPreviews: async () => [...saved.values()],
        savePreview: async (preview) => void saved.set(preview.id, preview),
        removePreview: async (id) => void saved.delete(id),
        ensurePreviewCode: async (project, fresh) =>
          codes.get(project) ?? codes.set(project, fresh).get(project) ?? '',
        appendAudit: async () => 0
      },
      directory: {
        activeUserIdsFor: (project) => directory.activeUserIdsFor(project),
        principalForDevice: (id) => directory.principalForDevice(id),
        user: (id) => directory.user(id),
        owner: () => directory.owner(),
        get isLoaded() {
          return directory.isLoaded
        }
      },
      projectName: (project) => (project in FOLDERS ? project : null),
      isPaired: (device) => !signedOut.includes(device),
      address,
      apps,
      gate
    })
    const orcaUrl = 'http://127.0.0.1:6768/web-index.html'
    setTeamPreviewSite(new PreviewSite({ previews, address, orcaUrl, apps, gate }))
  }
  restart()
  const wss = new WebSocketServer({ server: orca })
  wss.on('connection', (socket) => socket.send("Orca's own socket"))
  takeTeamUpgrades(orca, wss, {
    forget: (socket) => void uncounted.push(socket),
    recount: () => true
  })
  orcaPort = await listen(orca)
})

afterEach(async () => {
  sockets.splice(0).forEach((socket) => socket.terminate())
  for (const server of servers) {
    if (server instanceof Server) {
      server.closeAllConnections()
    }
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

it('no longer counts a preview as there once what it belongs to is deleted, so its app ends', async () => {
  const preview = await previews.start(actor('mia'), 'shop', appPort, 'project')
  const { createdAt } = [...saved.values()].find(({ id }) => id === preview.id)!
  signIn({})
  expect(previews.has({ id: preview.id, createdAt })).toBe(true)
  const { shop } = FOLDERS
  delete FOLDERS.shop
  expect(previews.has({ id: preview.id, createdAt })).toBe(false)
  FOLDERS.shop = shop
})

it('says why when a page can no longer be shown while the app is still at it', async () => {
  signIn({ mia: ['shop'], ben: ['shop'] })
  let asked = 0
  const port = await listen(createServer(() => void asked++))
  listeners = [{ host: '127.0.0.1', port, uid: ACCOUNTS.mia, inode: 7 }]
  const { id, url } = await previews.start(actor('mia'), 'shop', port, 'project')
  const { cookie } = await enter('ben', id)
  const lost = visit(url, { cookie })
  await vi.waitFor(() => expect(asked).toBe(1))
  signIn({ mia: ['shop'] })
  previews.recheck()
  expect((await lost).status).toBe(403)

  signIn({ mia: ['shop'], ben: ['shop'] })
  const ended = visit(url, { cookie })
  await vi.waitFor(() => expect(asked).toBe(2))
  signIn({ ben: ['shop'] })
  previews.recheck()
  expect((await ended).status).toBe(404)
})

it('does not bring a link back that ended after a restart, before anyone opened it', async () => {
  const { url } = await previews.start(actor('mia'), 'shop', appPort, 'everyone')
  restart()
  signIn({})
  previews.recheck()
  // Time to read what is saved, without anyone at the link.
  await new Promise((resolve) => setImmediate(resolve))
  signIn({ mia: ['shop'] })
  previews.recheck()
  expect((await visit(url)).status).toBe(404)
})

it('keeps a preview while the server is still finding out who has which project', async () => {
  const { url } = await previews.start(actor('mia'), 'shop', appPort, 'everyone')
  restart()
  directory = new TeamDirectory()
  directory.noteLink('mia-laptop', actor('mia'))
  previews.recheck()
  const early = await visit(url)
  expect([early.status, early.headers.refresh]).toEqual([503, '3'])
  signIn({ mia: ['shop'] })
  previews.recheck()
  expect((await visit(url)).status).toBe(200)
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
  const other = 'http://preview-other.localhost:6768'
  expect((await connect(hostOf(url), { origin: other, cookie })).first).toContain('403')
  expect((await connect(hostOf(url), { cookie })).first).toContain('403')
  const script = {
    'sec-fetch-site': 'same-site',
    'sec-fetch-mode': 'no-cors',
    'sec-fetch-dest': 'script'
  }
  expect((await visit(url, { ...script, cookie })).status).toBe(403)
  expect((await visit(url, { origin: other, cookie })).status).toBe(403)

  // The app's own service worker, which asks for the page that somebody opens from elsewhere.
  const worker = {
    'sec-fetch-site': 'cross-site',
    'sec-fetch-mode': 'navigate',
    'sec-fetch-dest': 'empty'
  }
  expect((await visit(url, { ...worker, cookie })).status).toBe(200)
  expect((await visit(url, worker)).status).toBe(302)
  expect((await visit(url, { ...worker, 'sec-fetch-dest': 'iframe', cookie })).status).toBe(403)

  expect((await connect('127.0.0.1:6768', { origin: url })).first).toContain('403')
  expect((await connect('127.0.0.1:6768', {})).first).toBe("Orca's own socket")
  const own = await visit('http://127.0.0.1:6768/web-index.html')
  expect([own.text, own.headers['x-frame-options']]).toEqual(["Orca's own page", 'SAMEORIGIN'])
  // Also not under any other name there: whatever guards Orca's address doesn't guard these.
  for (const name of ['preview-other.localhost', 'orca.localhost', 'a.preview-other.localhost.']) {
    expect((await visit(`http://${name}:6768/web-index.html`)).status, name).toBe(404)
    expect((await connect(`${name}:6768`, {})).first, name).toContain('404')
  }
})

it("doesn't hand a visitor's connection to an app that refuses live reload", async () => {
  const { url } = await previews.start(actor('mia'), 'shop', appPort, 'everyone')
  const plain = createServer((asked, answer) => {
    seen.push(asked.headers)
    answer.end('no live reload here')
  })
  listeners = [{ host: '127.0.0.1', port: await listen(plain), uid: ACCOUNTS.mia, inode: 7 }]
  const [{ port }] = listeners
  const own = await previews.start(actor('mia'), 'shop', port, 'everyone')
  const head = (host: string, more = '') => `GET /live HTTP/1.1\r\nhost: ${host}\r\n${more}\r\n`

  const socket = dial(orcaPort, '127.0.0.1')
  let answer = ''
  socket.on('data', (chunk) => (answer += String(chunk)))
  const ended = new Promise((resolve) => socket.once('close', resolve))
  const upgrade = 'connection: Upgrade\r\nupgrade: websocket\r\n'
  // As a proxy does that sends the next visitor's request over the same connection.
  socket.write(head(hostOf(own.url), upgrade) + head(hostOf(url), 'cookie: orca-preview=other\r\n'))
  await ended
  expect(answer).toMatch(/^HTTP\/1\.1 200 Refused\r\nconnection: close\r\n/)
  expect(answer.match(/HTTP\/1\.1/g)).toHaveLength(1)
  expect(seen).toHaveLength(1)
})

it('outlives an app that answers nonsense, and passes on every kind of request', async () => {
  let answer = ''
  let sent = ''
  const open = new Set<Socket>()
  const raw = createRawServer((socket) => {
    open.add(socket)
    socket.on('error', () => {})
    socket.once('close', () => open.delete(socket))
    socket.on('data', (chunk) => {
      sent += String(chunk)
      if (sent.endsWith('\r\n\r\n')) {
        socket.write(answer)
      }
    })
  })
  const port = await listen(raw)
  listeners = [{ host: '127.0.0.1', port, uid: ACCOUNTS.mia, inode: 7 }]
  const { url } = await previews.start(actor('mia'), 'shop', port, 'everyone')
  for (const [line, status] of [
    ['000 No', 503],
    ['099 Low', 503],
    ['101 Switching Protocols\r\nconnection: Upgrade\r\nupgrade: websocket', 503],
    ['101 Switching Protocols', 503],
    ['200 OK\r\nx: \x01', 503],
    ['204 No Content', 204]
  ] as const) {
    answer = `HTTP/1.1 ${line}\r\n\r\n`
    sent = ''
    expect((await visit(url)).status, line).toBe(status)
    sent = ''
    expect((await connect(hostOf(url), { origin: url })).first, line).not.toBe('')
  }
  await vi.waitFor(() => expect(open.size).toBe(0))

  answer = 'HTTP/1.1 200 OK\r\n\r\n'
  sent = ''
  const visitor = dial(orcaPort, '127.0.0.1')
  visitor.write(
    `DELETE /cart HTTP/1.1\r\nhost: ${hostOf(url)}\r\ntransfer-encoding: chunked\r\n\r\n2\r\nid\r\n0\r\n\r\n`
  )
  await vi.waitFor(() => expect(sent).toMatch(/^DELETE \/cart [^]*\r\n\r\n2\r\nid\r\n0\r\n\r\n$/))
  visitor.destroy()
})

it('takes in the rest of an upload that the app has answered early', async () => {
  const port = await listen(
    createRawServer((socket) =>
      socket.once('data', () => {
        socket.pause()
        socket.write('HTTP/1.1 413 Too Big\r\ncontent-length: 7\r\n\r\ntoo big')
      })
    )
  )
  listeners = [{ host: '127.0.0.1', port, uid: ACCOUNTS.mia, inode: 7 }]
  const { url } = await previews.start(actor('mia'), 'shop', port, 'everyone')
  const proxy = dial(orcaPort, '127.0.0.1')
  let answers = ''
  proxy.on('data', (chunk) => (answers += String(chunk)))
  const size = 3_000_000
  proxy.write(`POST / HTTP/1.1\r\nhost: ${hostOf(url)}\r\ncontent-length: ${size}\r\n\r\n`)
  proxy.write(Buffer.alloc(size))
  proxy.write('GET /team/sign-in HTTP/1.1\r\nhost: 127.0.0.1:6768\r\n\r\n')
  await vi.waitFor(() => expect(answers).toContain("Orca's own page"), 3000)
  expect(answers).toMatch(/^HTTP\/1\.1 413 /)
  proxy.destroy()
})

it('gives up on an app that never agrees to live reload, and when the visitor leaves', async () => {
  const asked: Socket[] = []
  const port = await listen(createRawServer((socket) => asked.push(socket.resume())))
  listeners = [{ host: '127.0.0.1', port, uid: ACCOUNTS.mia, inode: 7 }]
  const { url } = await previews.start(actor('mia'), 'shop', port, 'everyone')
  const ask = async (): Promise<Socket> => {
    const [visitor, before] = [dial(orcaPort, '127.0.0.1'), asked.length]
    visitor.write(
      `GET /live HTTP/1.1\r\nhost: ${hostOf(url)}\r\nconnection: Upgrade\r\nupgrade: websocket\r\n\r\n`
    )
    await vi.waitFor(() => expect(asked).toHaveLength(before + 1))
    return visitor
  }

  const leaving = await ask()
  leaving.end()
  await vi.waitFor(() => expect(asked[0].destroyed).toBe(true), 3000)

  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  const waiting = await ask()
  let answer = ''
  waiting.on('data', (chunk) => (answer += String(chunk)))
  vi.advanceTimersByTime(30_000)
  vi.useRealTimers()
  await vi.waitFor(() =>
    expect([answer.slice(0, 12), asked[1].destroyed]).toEqual(['HTTP/1.1 504', true])
  )
})

it('reaches an app on all addresses where the computer has no ::1, but not whoever has it on IPv4', async () => {
  const everywhere = { host: '::', port: appPort, uid: ACCOUNTS.mia, inode: 7 }
  listeners = [everywhere]
  const { url } = await previews.start(actor('mia'), 'shop', appPort, 'everyone')
  expect((await visit(url)).status).toBe(200)
  for (const host of ['127.0.0.1', '0.0.0.0', '::ffff:127.0.0.1']) {
    listeners = [everywhere, { host, port: appPort, uid: ACCOUNTS.ben, inode: 8 }]
    expect((await visit(url)).status, host).toBe(503)
  }
})

it('counts connections to previews apart from those of people who have yet to sign in', async () => {
  const { url } = await previews.start(actor('mia'), 'shop', appPort, 'everyone')
  await connect(hostOf(url), { origin: url })
  expect(uncounted).toHaveLength(1)
  await visit(url)
  expect(uncounted).toHaveLength(2)
  await visit('http://127.0.0.1:6768/web-index.html')
  await connect('127.0.0.1:6768', {})
  expect(uncounted).toHaveLength(2)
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
      connection: 'keep-alive'
    }
  ])
  expect(headers['set-cookie']).toEqual(['app=1; Path=/'])
  expect(headers.location).toBe(`${url}/next?a=1`)
  expect(headers['cache-control']).toBe('private, max-age=60')
  expect(headers['cdn-cache-control']).toBe('no-store')
  for (const name of ['cloudflare-cdn-cache-control', 'x-accel-expires', 'clear-site-data']) {
    expect(headers, name).not.toHaveProperty(name)
  }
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
    expect((await visit(url)).status, String(uid)).toBe(503)
  }
  expect(seen).toHaveLength(1)
})

it('takes only an address that leaves room for a name of its own', () => {
  const chosen = previewAddress('https://*-preview.example.com', 'https://team.example.com')
  expect(chosen?.askedAt('P-abc-preview.example.com:443')).toEqual({
    id: 'p-abc',
    url: 'https://p-abc-preview.example.com'
  })
  const wide = previewAddress('https://*.example.com', 'https://team.example.com')
  for (const host of ['team.example.com', 'team.example.com:443', '127.0.0.1:6768', undefined]) {
    expect([chosen?.askedAt(host), wide?.askedAt(host)], host).toEqual([null, null])
  }
  expect(wide?.askedAt('other.example.com.')?.id).toBe('other')
  expect(previewAddress(undefined, 'https://team.example.com')).toBeNull()
  for (const wrong of ['https://example.com', 'https://a.*.com/x', '*.example.com', 'https://*']) {
    expect(() => previewAddress(wrong, 'https://team.example.com'), wrong).toThrow('must look like')
  }
})

it('puts names into a link that fit there, and finds the preview without them', () => {
  const address = previewAddress('https://*.example.net', 'https://team.example.com')
  const id = 'preview-k3x7m2qd5h-3000'
  const named = (project: string, person: string | null): string => {
    const url = address?.urlOf(id, { project, person }) ?? ''
    expect(address?.askedAt(hostOf(url)), url).toEqual({ id, url })
    expect(hostOf(url).split('.')[0].length).toBeLessThanOrEqual(63)
    return url.slice('https://'.length, -'-k3x7m2qd5h-3000.example.net'.length)
  }
  expect(named('Shop', 'Mia Jones')).toBe('shop-mia')
  expect(named('Shop', null)).toBe('shop')
  expect(named("Ben's Café_2.0", 'søren.b@example.com')).toBe('bens-cafe-2-0-soren-b')
  expect(named('магазин', 'Міа')).toBe('preview')
  expect(named(`${'long '.repeat(20)}`, 'Bartholomew-Maximilian')).toBe(
    'long-long-long-long-long-long-bartholomew-maxi'
  )
  // Where they don't fit, and for a link from before links were fixed, there are none.
  const narrow = previewAddress(`https://${'x'.repeat(36)}-*.example.net`, 'https://example.com')
  const names = { project: 'Shop', person: 'Mia' }
  expect(narrow?.urlOf(id, names)).toBe(`https://${'x'.repeat(36)}-${id}.example.net`)
  expect(address?.urlOf('preview-old', names)).toBe('https://preview-old.example.net')
})

it('says whose a preview is only to people with the project, and leads old links to it', async () => {
  signIn({ mia: ['shop'], sam: ['shop'], ben: ['bank'] })
  const { id, url } = await previews.start(actor('mia'), 'shop', appPort)
  const fixed = id.slice('preview-'.length)
  const at = (name: string): string => `http://${name}${fixed}.localhost:6768`
  expect(url).toBe(at('shop-mia-'))

  // Without her name in the link, nobody else hears it.
  for (const old of [at('preview-'), at('shop-sam-')]) {
    const stranger = await visit(`${old}/cart`)
    expect(stranger.status).toBe(302)
    const told = JSON.stringify([stranger.headers, stranger.text]).replaceAll(fixed, '')
    expect(told).not.toMatch(/mia/i)
  }
  const pass = async (person: Person, name: string): Promise<string> => {
    const entered = await visit((await previews.open(viewer(person), id, '/')).replace(url, name))
    return entered.headers['set-cookie']?.[0].split(';')[0] ?? ''
  }
  const cookie = await pass('sam', at('preview-'))
  const led = await visit(`${at('preview-')}/cart?x=1`, { cookie })
  expect(led.headers.location).toContain(`${url}/.orca-preview/enter?ticket=`)
  const entered = await visit(led.headers.location ?? '')
  expect(entered.headers.location).toBe(`${url}/cart?x=1`)
  // What a page that is still open there asks for goes on.
  const kept = await visit(`${at('preview-')}/data`, { cookie, accept: '*/*' })
  expect(kept.text).toBe('the shop at /data')

  const open = await previews.setAudience(actor('mia'), 'shop', id, 'everyone')
  expect(open.url).toBe(at('shop-'))
  for (const old of [at('preview-'), url]) {
    expect((await visit(`${old}/cart?x=1`)).headers.location).toBe(`${open.url}/cart?x=1`)
  }
  expect((await visit(`${open.url}/cart`)).text).toBe('the shop at /cart')
})

it('asks for a new sign-in after 12 hours, however often a link leads on to another', () => {
  let hours = 0
  const gate = new PreviewGate(false, () => hours * 60 * 60_000)
  const enter = (who: Parameters<typeof gate.ticket>[1]): string =>
    gate.enter('preview-a', gate.ticket('preview-a', who, '/'))?.cookie.split(';')[0] ?? ''
  let cookie = enter(viewer('mia'))
  for (hours of [5, 11]) {
    const known = gate.viewerOf('preview-a', cookie)
    expect(known, String(hours)).toMatchObject(viewer('mia'))
    cookie = known ? enter(known) : ''
  }
  hours = 12
  expect(gate.viewerOf('preview-a', cookie)).toBeNull()
})

it('gives a port of a project the same link for good, and nobody can guess it', async () => {
  const start = (audience?: 'everyone') => previews.start(actor('mia'), 'shop', appPort, audience)
  const { id, url } = await start('everyone')
  expect(id).toMatch(new RegExp(`^preview-[a-z2-7]{10}-${appPort}$`))
  expect((await start()).audience).toBe('everyone')

  await previews.stop(actor('mia'), 'shop', id)
  restart()
  expect((await visit(url)).status).toBe(404)
  // Stopped, so it is not for everyone any more.
  expect(await start()).toMatchObject({ id, audience: 'project' })
  expect((await visit(url)).status).toBe(302)

  const other = await listen(createServer((_, answer) => answer.end('the admin page')))
  listeners.push({ host: '127.0.0.1', port: other, uid: SHOP_CHATS, inode: 8 })
  folderOf[8] = '/work/shop/admin'
  const admin = await previews.start(actor('mia'), 'shop', other, 'everyone')
  expect(admin.id).toBe(id.replace(/\d+$/, String(other)))
  expect((await visit(admin.url)).text).toBe('the admin page')

  listeners.push({ host: '127.0.0.1', port: appPort, uid: BANK_CHATS, inode: 10 })
  folderOf[10] = '/work/bank'
  const bank = await previews.start(actor('ben'), 'bank', appPort)
  expect(bank.id.slice(0, 18)).not.toBe(id.slice(0, 18))
})

it('never shows another app at a link, or to those the one before it was for', async () => {
  signIn({ mia: ['shop'], ben: ['shop'] })
  const { id, url } = await previews.start(actor('mia'), 'shop', appPort, 'everyone')
  const { socket } = await connect(hostOf(url), { origin: url })
  const takes = (uid: number, inode: number, folder: string): void => {
    listeners = [{ host: '127.0.0.1', port: appPort, uid, inode }]
    folderOf[inode] = folder
  }

  // Her app again, then others: in another worktree, a chat's in the same folder, and a teammate's.
  takes(ACCOUNTS.mia, 20, '/work/shop/web')
  expect((await visit(url)).status).toBe(200)
  for (const [uid, inode, folder] of [
    [ACCOUNTS.mia, 21, '/work/shop/other'],
    [SHOP_CHATS, 22, '/work/shop/web'],
    [ACCOUNTS.ben, 23, '/work/shop/web']
  ] as const) {
    takes(uid, inode, folder)
    expect((await visit(url)).status, String(inode)).toBe(503)
  }
  expect((await previews.list(actor('ben'), 'shop')).apps).toMatchObject([{ hasPreview: false }])

  // While hers runs too, on another address of the computer, the link stays hers.
  listeners.push({ host: '::1', port: appPort, uid: ACCOUNTS.mia, inode: 20 })
  await expect(previews.start(actor('ben'), 'shop', appPort)).rejects.toThrow('still running')
  listeners.pop()

  // Ben opens his own there. Whoever came for hers doesn't get it.
  const ended = closed(socket)
  const bens = await previews.start(actor('ben'), 'shop', appPort)
  expect(bens).toMatchObject({ id, audience: 'project', startedBy: null })
  expect(await ended).toBe(true)
  expect((await visit(url)).status).toBe(302)
  await expect(previews.setAudience(actor('mia'), 'shop', id, 'everyone')).rejects.toThrow(
    'Only whoever started this app'
  )
})

it("lets everyone in the project change the preview of a chat's app", async () => {
  signIn({ mia: ['shop'], ben: ['shop'] })
  listeners = [{ host: '127.0.0.1', port: appPort, uid: SHOP_CHATS, inode: 9 }]
  const { id } = await previews.start(actor('mia'), 'shop', appPort)
  await previews.setAudience(actor('ben'), 'shop', id, 'everyone')
  // What a window opens leaves someone else's choice as it is: it may not have shown it yet.
  const opened = await previews.start(actor('ben'), 'shop', appPort, 'project', { opensOnly: true })
  expect(opened.audience).toBe('everyone')
  await previews.stop(actor('ben'), 'shop', id)
})

it('never shows another command of the server at a link, not even until it has one', async () => {
  const runs = (inode: number, command: string): void => {
    listeners = [{ host: '127.0.0.1', port: appPort, uid: SHOP_CHATS, inode }]
    folderOf[inode] = '/work/shop'
    commandOf[inode] = command
  }
  runs(30, 'dev')
  // Nobody gets the link of a command that was cancelled, so nobody would end it either.
  const gone = AbortSignal.abort(new Error('cancelled'))
  const cancelled = previews.start(actor('mia'), 'shop', appPort, 'everyone', { gone })
  await expect(cancelled).rejects.toThrow('cancelled')
  expect((await previews.list(actor('mia'), 'shop')).previews).toEqual([])
  const { url } = await previews.start(actor('mia'), 'shop', appPort, 'everyone')
  runs(31, 'dev')
  expect((await visit(url)).status).toBe(200)
  runs(32, 'admin')
  expect((await visit(url)).status).toBe(503)
  expect((await previews.start(actor('mia'), 'shop', appPort)).audience).toBe('project')
  expect((await visit(url)).status).toBe(302)
})

it('gives an agent in a chat only what chats started, whoever it writes for', async () => {
  signIn({ mia: ['shop'], ben: ['shop'] })
  const own = await previews.start(actor('mia'), 'shop', appPort)
  for (const role of ['member', 'owner'] as const) {
    const chat = { id: 'mia', role, isChat: true }
    expect((await previews.list(chat, 'shop')).apps).toEqual([])
    await expect(previews.start(chat, 'shop', appPort, 'everyone')).rejects.toThrow('chats started')
    await expect(previews.stop(chat, 'shop', own.id)).rejects.toThrow('Only whoever started')
    await expect(previews.setAudience(chat, 'shop', own.id, 'everyone')).rejects.toThrow('Only')
  }
  // Beside it, on another address of the computer, runs what the server started for the chat.
  listeners.unshift({ host: '::1', port: appPort, uid: SHOP_CHATS, inode: 9 })
  commandOf[9] = 'dev'
  await previews.stop(actor('mia'), 'shop', own.id)
  const kept = { account: SHOP_CHATS, commandHash: 'dev' }
  await previews.start(actor('mia'), 'shop', appPort, undefined, { kept })
  expect([...saved.values()]).toMatchObject([{ app: { ofChats: true, commandHash: 'dev' } }])
})

it('keeps the links from before they were fixed', async () => {
  const old = { projectId: 'shop', port: appPort, createdBy: 'mia', createdAt: 1, app: null }
  saved.set('preview-old', { ...old, id: 'preview-old', audience: 'everyone' })
  restart()
  expect((await visit('http://preview-old.localhost:6768/')).status).toBe(200)
  const now = await previews.start(actor('mia'), 'shop', appPort)
  expect([now.id === 'preview-old', now.audience]).toEqual([false, 'project'])
})
