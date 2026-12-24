// @orca-isolated-worker: the team store runs in a real worker thread that ends with the test file.
// A server made by orcad's own start function on a throwaway profile, and people who use it only from
// outside: over HTTP, over the socket their app opens, or with the command on the server itself.
import { spawn, execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { buildSync } from 'esbuild'
import { afterAll, afterEach, vi } from 'vitest'
import { z } from 'zod'
import { RemoteRuntimeRequestConnection } from '../../../shared/remote-runtime/requests/remote-runtime-request-connection'
import { pairedRuntimeConnectionFromOffer } from '../../../shared/remote-runtime/pairing/paired-runtime-connection'
import { parsePairingCode } from '../../../shared/remote-runtime/pairing/pairing'
import { closeTestStores, createStore, testState } from '../../persistence/persistence-test-harness'
import { OrcaRuntimeService } from '../../runtime/orca-runtime'
import { setTeamRuntime } from '../../team/admin/team-runtime'
import { setActiveTeamDirectory } from '../../team/authz/team-directory'
import { setTeamHttpHandler } from '../../team/http/team-http-registry'
import type * as WorkerEntry from '../../worker-threads/worker-thread-entry-path'
import { createOrcadRuntimeRpcServer } from './orcad-runtime-rpc'

const COMMAND = resolve('config/docker/orca-team/orca-team.mjs')
const scratch = mkdtempSync(join(tmpdir(), 'orcad-team-'))
// Where Claude Code is installed, a server sets it up a moment after it started: not the real one's.
process.env.CLAUDE_CONFIG_DIR = join(scratch, 'claude')
const { workerFile } = vi.hoisted(() => ({ workerFile: { path: '' } }))

// Only the place of the worker's file differs from a real server: no build has made one here.
vi.mock('../../worker-threads/worker-thread-entry-path', async (importOriginal) => {
  const actual = await importOriginal<typeof WorkerEntry>()
  return {
    ...actual,
    resolveWorkerThreadEntryPath: (
      ...[layout, file]: Parameters<typeof actual.resolveWorkerThreadEntryPath>
    ) =>
      file === 'team-store-worker-entry.js'
        ? workerFile.path
        : actual.resolveWorkerThreadEntryPath(layout, file)
  }
})

const running: { stop: () => Promise<void> }[] = []
const connections = new Set<RemoteRuntimeRequestConnection>()

/** What one server leaves behind in this process; a real one ends with it. */
function forgetTeam(): void {
  setTeamHttpHandler(null)
  setActiveTeamDirectory(null)
  setTeamRuntime(null)
}

afterEach(async () => {
  for (const connection of connections) {
    connection.close()
  }
  connections.clear()
  await Promise.all(running.splice(0).map((server) => server.stop()))
  await closeTestStores()
  vi.unstubAllEnvs()
  forgetTeam()
})
afterAll(() => rmSync(scratch, { recursive: true, force: true }))

export type RunningServer = Awaited<ReturnType<typeof startServer>>

export function newProfile(): string {
  return mkdtempSync(join(scratch, 'profile-'))
}

/** Starts a server as `orcad --port 0` does. `env` is what its service was given. */
export async function startServer(profile: string, env: Record<string, string>) {
  if (!workerFile.path) {
    workerFile.path = join(scratch, 'team-store-worker-entry.js')
    buildSync({
      entryPoints: [resolve('src/main/team/store/team-store-worker-entry.ts')],
      outfile: workerFile.path,
      bundle: true,
      platform: 'node',
      format: 'cjs',
      logLevel: 'silent'
    })
  }
  const webClientRoot = join(scratch, 'web')
  mkdirSync(webClientRoot, { recursive: true })
  writeFileSync(join(webClientRoot, 'web-index.html'), '<title>Orca Web</title>')
  vi.stubEnv('ORCA_TEAM_MODE', undefined)
  for (const [name, value] of Object.entries(env)) {
    vi.stubEnv(name, value)
  }
  testState.dir = profile
  const store = createStore()
  const server = createOrcadRuntimeRpcServer(
    new OrcaRuntimeService(store),
    profile,
    { port: 0, webClientRoot },
    '127.0.0.1'
  )
  await server.start()
  running.push(server)
  const endpoint = server.getWebSocketEndpoint()
  if (!endpoint) {
    throw new Error('the server did not open its web address')
  }
  const { port } = new URL(endpoint)
  return {
    profile,
    port,
    url: `http://127.0.0.1:${port}`,
    /** Ends it as a restart does: the profile stays. */
    stop: async () => {
      running.splice(running.indexOf(server), 1)
      await server.stop()
      await store.flushPendingOrThrowAsync()
      await closeTestStores()
      forgetTeam()
    }
  }
}

/** One page or file, as a browser asks for it. */
export async function get(server: RunningServer, path: string) {
  const response = await fetch(`${server.url}${path}`, { redirect: 'manual' })
  return {
    status: response.status,
    leadsTo: response.headers.get('location'),
    type: response.headers.get('content-type'),
    text: await response.text()
  }
}

export async function post(server: RunningServer, route: string, body: unknown) {
  const response = await fetch(`${server.url}/team/api/${route}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body)
  })
  const answer: unknown = await response.json()
  return { status: response.status, answer }
}

const SignedIn = z.object({
  user: z.object({ id: z.string(), role: z.string() }),
  pairingUrl: z.string()
})
/** Somebody who signed in, and the connection that their app has open. */
export type Person = {
  user: z.infer<typeof SignedIn>['user']
  /** The same device on another start of the server, which then has another port. */
  on: (server: RunningServer) => Person
  /** The answer to a call that must succeed. */
  call: (method: string, params?: unknown) => Promise<unknown>
  /** The words the person's app gets when it is refused; null when the call went through. */
  refusal: (method: string, params?: unknown) => Promise<string | null>
}

/** Signs in or joins, and connects with the link that gives, as the person's app does. */
export async function enter(server: RunningServer, route: string, body: unknown): Promise<Person> {
  const { status, answer } = await post(server, route, body)
  if (status >= 300) {
    throw new Error(`${route} answered ${status}: ${JSON.stringify(answer)}`)
  }
  return connect(SignedIn.parse(answer), server)
}

function connect({ user, pairingUrl }: z.infer<typeof SignedIn>, server: RunningServer): Person {
  const offer = parsePairingCode(pairingUrl)
  if (!offer) {
    throw new Error('the sign-in gave no usable link')
  }
  const on = ({ port }: RunningServer): Person => {
    // The link names the public address. Its tunnel ends at this port.
    const connection = new RemoteRuntimeRequestConnection(
      pairedRuntimeConnectionFromOffer({ ...offer, endpoint: `ws://127.0.0.1:${port}` })
    )
    connections.add(connection)
    const request = async (method: string, params: unknown) => {
      for (;;) {
        const answer = await connection.request<unknown>(method, params, 30_000)
        // Only in the first moments after a start.
        if (answer.ok || !answer.error.message.includes('still loading its members')) {
          return answer
        }
        await new Promise((done) => setTimeout(done, 50))
      }
    }
    return {
      user,
      on,
      call: async (method, params = null) => {
        const answer = await request(method, params)
        if (!answer.ok) {
          throw new Error(`${method}: ${answer.error.message}`)
        }
        return answer.result
      },
      refusal: async (method, params = null) => {
        const answer = await request(method, params)
        return answer.ok ? null : answer.error.message
      }
    }
  }
  return on(server)
}

/** Runs `orca-team` in a shell on the server. */
export function orcaTeam(server: RunningServer, args: string[], input = '') {
  return new Promise<{ code: number | null; stdout: string; stderr: string }>((done, fail) => {
    const child = spawn('node', [COMMAND, ...args], {
      env: { ...process.env, ORCA_USER_DATA_PATH: server.profile }
    })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', (chunk) => (stdout += String(chunk)))
    child.stderr.on('data', (chunk) => (stderr += String(chunk)))
    child.on('error', fail)
    child.on('close', (code) => done({ code, stdout, stderr }))
    child.stdin.on('error', () => {})
    child.stdin.end(input)
  })
}

/** A repository on the server's disk. */
export function makeRepository(name: string): string {
  const folder = join(mkdtempSync(join(scratch, 'projects-')), name)
  mkdirSync(folder)
  const git = (...args: string[]) => execFileSync('git', args, { cwd: folder, stdio: 'pipe' })
  git('init', '-q', '-b', 'main')
  git('config', 'user.name', 'Olivia')
  git('config', 'user.email', 'olivia@example.com')
  git('commit', '-q', '--allow-empty', '-m', 'start')
  return folder
}
