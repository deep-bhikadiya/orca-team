// Runs an app for a preview, as the account it is for. The server starts this and holds its input open: when
// that closes, the app ends. So an app outlives the chat or terminal that asked for it, but never the server.
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import {
  appendFileSync,
  readFileSync,
  readdirSync,
  readlinkSync,
  rmSync,
  statSync,
  writeFileSync
} from 'node:fs'
import { get } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'

const LOOK_EVERY_MS = 300
/** How long to go on looking for a web page once the app has opened a port without one. */
const PAGE_WAIT_MS = 10_000
const SETTLE_MS = 1_500
const LOG_BYTES = 1024 * 1024
const TAIL_BYTES = 4_000
const DAY_MS = 24 * 60 * 60_000
/** Tells the app's programs, also those that no longer belong to what started them. After the id comes which command
 *  it is, for preview-listeners.ts. This program has that from the server, for apps that clear their environment. */
const MARK = 'ORCA_PREVIEW_APP'
/** Whoever reaches one of these can run commands as the account. */
const DEBUGGER_PORTS = new Set([9222, 9229, 9230])

const id = randomBytes(6).toString('hex')
const log = join(tmpdir(), `orca-preview-${id}.log`)
let logged = 0
let tail = ''

const quietly = (read, otherwise) => {
  try {
    return read()
  } catch {
    return otherwise
  }
}

function note(chunk) {
  tail = (tail + chunk).slice(-TAIL_BYTES)
  logged += Buffer.byteLength(chunk)
  // A full disk must not stop the app.
  quietly(() => {
    if (logged > LOG_BYTES) {
      writeFileSync(log, `[Earlier output was removed.]\n${tail}`, { mode: 0o600 })
      logged = tail.length
    } else {
      appendFileSync(log, chunk, { mode: 0o600 })
    }
  })
}

const say = (answer) => process.stdout.write(`${JSON.stringify(answer)}\n`)

/** The app's programs, by process id, with when each started: the number alone may be another program's later. */
let known = new Map()

function runningPrograms() {
  const all = new Map()
  for (const name of readdirSync('/proc').filter((one) => /^\d+$/.test(one))) {
    const stat = quietly(() => readFileSync(`/proc/${name}/stat`, 'utf8'), '')
    // The program's name comes before this, and may hold anything.
    const [state, parent, ...more] = stat.slice(stat.lastIndexOf(')') + 2).split(' ')
    if (stat && state !== 'Z' && Number(name) !== process.pid) {
      all.set(Number(name), { parent: Number(parent), started: more[17] })
    }
  }
  return all
}

const isMarked = (pid) =>
  quietly(
    () =>
      readFileSync(`/proc/${pid}/environ`, 'utf8')
        .split('\0')
        .some((one) => one.startsWith(`${MARK}=${id}.`)),
    false
  )

/** Some tools give the programs they start only a part of their own environment, so what started them counts too. */
function programs() {
  const all = runningPrograms()
  const mine = new Set(
    [...all].flatMap(([pid, { started }]) =>
      known.get(pid) === started || isMarked(pid) ? [pid] : []
    )
  )
  for (let size = -1; size !== mine.size;) {
    size = mine.size
    all.forEach(({ parent }, pid) => mine.has(parent) && mine.add(pid))
  }
  known = new Map([...mine].map((pid) => [pid, all.get(pid).started]))
  return [...mine]
}

/** The ports that the app's own programs listen on, with the address to reach each at. */
function openPorts() {
  const sockets = new Set(
    programs().flatMap((pid) =>
      quietly(() => readdirSync(`/proc/${pid}/fd`), []).map((fd) =>
        quietly(() => readlinkSync(`/proc/${pid}/fd/${fd}`), '')
      )
    )
  )
  const ports = new Map()
  for (const table of ['tcp', 'tcp6']) {
    for (const line of quietly(() => readFileSync(`/proc/net/${table}`, 'utf8'), '').split('\n')) {
      const [, local, , state, , , , , , inode] = line.trim().split(/\s+/)
      const [address, hex] = (local ?? '').split(':')
      const port = Number.parseInt(hex, 16)
      if (state === '0A' && sockets.has(`socket:[${inode}]`) && !DEBUGGER_PORTS.has(port)) {
        const hosts =
          table === 'tcp' ? ['127.0.0.1'] : /^0+$/.test(address) ? ['::1', '127.0.0.1'] : ['::1']
        ports.set(port, [...(ports.get(port) ?? []), ...hosts])
      }
    }
  }
  return ports
}

function hasPageAt(host, port) {
  return new Promise((resolve) => {
    const asked = get(
      {
        host,
        port,
        path: '/',
        agent: false,
        headers: { accept: 'text/html', host: `localhost:${port}` }
      },
      (response) => {
        response.destroy()
        const { statusCode = 0, headers } = response
        resolve(
          statusCode < 400 && (statusCode >= 300 || /html/.test(headers['content-type'] ?? ''))
        )
      }
    )
    asked.setTimeout(PAGE_WAIT_MS, () => asked.destroy())
    asked.on('error', () => resolve(false))
  })
}

async function hasPage([port, hosts]) {
  for (const host of hosts) {
    if (await hasPageAt(host, port)) {
      return true
    }
  }
  return false
}

const only = (port, all) => ({
  port,
  others: [...all.keys()].filter((other) => other !== port).toSorted((one, other) => one - other)
})

/** The port to show, or null when the app ended or opened none in time. */
async function portToShow(wanted, until, hasEnded, hasFailed) {
  const seen = new Set()
  let since = 0
  for (;;) {
    const ports = openPorts()
    if (wanted !== undefined && ports.has(wanted)) {
      return only(wanted, ports)
    }
    let pages = []
    if (wanted === undefined && ports.size > 0) {
      if ([...ports.keys()].some((port) => !seen.has(port))) {
        since = Date.now()
        ports.forEach((_, port) => seen.add(port))
      }
      const found = await Promise.all(
        [...ports].map(async (one) => ((await hasPage(one)) ? one[0] : null))
      )
      pages = found.filter((port) => port !== null)
      // What a failed command left behind, such as a build tool's own server, is not the app.
      const isApp = pages.length > 0 || !hasFailed()
      const waited = Date.now() - since
      const isTime = waited >= (pages.length > 0 ? SETTLE_MS : PAGE_WAIT_MS)
      if (isApp && (isTime || Date.now() >= until)) {
        const port = Math.min(...(pages.length > 0 ? pages : ports.keys()))
        return { ...only(port, ports), hasPage: pages.length > 0 }
      }
    }
    if (Date.now() >= until || hasEnded() || (pages.length === 0 && hasFailed())) {
      return null
    }
    await wait(LOOK_EVERY_MS)
  }
}

function forgetOldLogs() {
  for (const name of quietly(() => readdirSync(tmpdir()), [])) {
    const path = join(tmpdir(), name)
    if (/^orca-preview-\w+\.log$/.test(name)) {
      quietly(() => Date.now() - statSync(path).mtimeMs > DAY_MS && rmSync(path))
    }
  }
}

const signal = (pids, name) => pids.forEach((pid) => quietly(() => process.kill(pid, name)))

let stopping = null
function stop() {
  stopping ??= (async () => {
    signal(programs(), 'SIGTERM')
    for (let tries = 0; tries < 20 && programs().length > 0; tries += 1) {
      await wait(100)
    }
    // Again, because one of them may start another while this looks.
    for (let left = programs(); left.length > 0; left = programs()) {
      signal(left, 'SIGKILL')
      await wait(50)
    }
  })()
  return stopping
}

const isSetting = (word) => /^[A-Za-z_]\w*=/.test(word)

function programOf(command) {
  if (command.length === 1 && /\s/.test(command[0])) {
    return ['/bin/bash', '-c', command[0]]
  }
  const isAfterSettings = isSetting(command[0]) && !command.every(isSetting)
  return isAfterSettings ? ['/usr/bin/env', ...command] : command
}

async function run({ folder, command, env, port, waitMs }) {
  forgetOldLogs()
  const [program, ...args] = programOf(command)
  process.chdir(folder)
  let ended = ''
  let hasFailed = false
  const app = spawn(program, args, {
    cwd: folder,
    env: { ...env, [MARK]: `${id}.${process.env[MARK]}` },
    detached: true,
    // Some dev servers stop when their input ends, so it stays open.
    stdio: ['pipe', 'pipe', 'pipe']
  })
  known = new Map(
    [...runningPrograms()].flatMap(([pid, { started }]) =>
      pid === app.pid ? [[pid, started]] : []
    )
  )
  app.stdin.on('error', () => {})
  for (const output of [app.stdout, app.stderr]) {
    output.setEncoding('utf8')
    output.on('data', note)
  }
  app.on('error', (error) => (ended = `"${program}" could not be started: ${error.message}`))
  app.on('exit', (code, by) => {
    ended ||= `The app ended ${by ? `by ${by}` : `with exit code ${code}`}`
    hasFailed = code !== 0
  })
  const hasEnded = () => ended !== '' && programs().length === 0
  const shown = await portToShow(port, Date.now() + waitMs, hasEnded, () => hasFailed)
  if (!shown) {
    const late = `The app didn't open ${port === undefined ? 'a port' : `port ${port}`} within ${Math.round(waitMs / 1000)} seconds, so it was stopped. If it only needs longer, use --wait.`
    const why = hasFailed || hasEnded() ? `${ended}, before it opened a port.` : late
    await stop()
    say({ failed: why, output: tail })
    return
  }
  say({ ...shown, log })
  while (!hasEnded()) {
    await wait(1_000)
  }
}

process.stdout.on('error', () => void stop().then(() => process.exit()))
let asked = ''
let started = false
process.stdin.setEncoding('utf8')
process.stdin.on('data', (chunk) => {
  asked += started ? '' : String(chunk)
  if (started || !asked.includes('\n')) {
    return
  }
  started = true
  run(JSON.parse(asked)).then(
    () => process.exit(),
    async (error) => {
      await stop()
      say({ failed: String(error?.message ?? error), output: tail })
      process.exit(1)
    }
  )
})
process.stdin.on('close', () => void stop().then(() => process.exit()))
