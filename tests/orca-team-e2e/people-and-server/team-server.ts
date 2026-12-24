// A real server in team mode: the built `orcad` on a throwaway profile, or the Docker container that the
// workflow started. Tests use both in the same way.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { randomBytes } from 'node:crypto'
import { expect } from '@stablyai/playwright-test'
import { runProcess } from '@orca/process-host'
import { cleanupE2EDaemons } from '../../layout-owner-e2e/helpers/electron-process-shutdown'
import { orcadNodeExecutable } from '../../layout-owner-e2e/helpers/headless-layout-oracle-hosts'
import {
  isolatedServeProfile,
  spawnUntilReady
} from '../../layout-owner-e2e/helpers/orca-serve-cli-host'

export type TeamServer = {
  url: string
  owner: { email: string; password: string }
  /** Makes a Git repository on the server and returns its folder. */
  makeRepository: (name: string) => Promise<string>
  /** Runs a command on the server's computer as the server itself. */
  shell: (script: string) => Promise<string>
  restart: () => Promise<void>
  /** Whether open terminals live on when the server restarts. */
  keepsTerminals: boolean
  dispose: () => Promise<void>
}

const OWNER_EMAIL = 'owner@example.com'
/** What every repository holds; a member without the project must never see it. */
export const secretOf = (name: string): string => `secret of ${name}`

const makeRepositoryScript = (folder: string, name: string): string =>
  `mkdir -p '${folder}' && cd '${folder}' && git init -q -b main && echo '${secretOf(name)}' > notes.txt && ` +
  `git add -A && git -c user.name=Setup -c user.email=setup@example.com commit -q -m start`

async function run(program: string, args: string[], env?: NodeJS.ProcessEnv): Promise<string> {
  const { stdout } = await runProcess({
    program,
    args,
    timeoutMs: 120_000,
    ...(env ? { env } : {})
  })
  return String(stdout).trim()
}

async function answersInTeamMode(url: string): Promise<{ teamMode?: boolean; setUp?: boolean }> {
  try {
    return await (await fetch(`${url}/team/api/status`)).json()
  } catch {
    return {}
  }
}

async function freePort(): Promise<number> {
  const probe = createServer()
  await new Promise<void>((resolve) => probe.listen(0, '127.0.0.1', resolve))
  const address = probe.address()
  await new Promise((resolve) => probe.close(resolve))
  if (!address || typeof address === 'string') {
    throw new Error('no free port')
  }
  return address.port
}

async function plainServer(): Promise<TeamServer> {
  const node = orcadNodeExecutable()
  if (!node) {
    throw new Error('out/orcad is missing: run pnpm build:orcad and pnpm build:web')
  }
  const scratch = mkdtempSync(path.join(os.tmpdir(), 'team-'))
  const profile = path.join(scratch, 'profile')
  mkdirSync(profile)
  const port = await freePort()
  const url = `http://127.0.0.1:${port}`
  const env = {
    ...isolatedServeProfile(profile, {}).env,
    ORCA_USER_DATA: profile,
    ORCA_USER_DATA_PATH: profile,
    ORCA_TEAM_MODE: '1',
    ORCA_TEAM_PUBLIC_ADDRESS: url
  }
  const start = (): ReturnType<typeof spawnUntilReady<true>> =>
    spawnUntilReady({
      label: 'orcad in team mode',
      program: node,
      // oxfmt-ignore
      args: [
        path.resolve('out/orcad/orcad.js'), '--port', String(port), '--bind', '127.0.0.1',
        '--json', '--no-pairing', '--web-client-root', path.resolve('out/web')
      ],
      env,
      timeoutMs: 120_000,
      parseReady: (stdout) => (stdout.includes('\n') ? true : null)
    })
  let serve = await start()
  return {
    url,
    owner: { email: OWNER_EMAIL, password: randomBytes(12).toString('hex') },
    shell: (script) => run('sh', ['-c', script], env),
    makeRepository: async (name) => {
      const folder = path.join(scratch, 'projects', name)
      await run('sh', ['-c', makeRepositoryScript(folder, name)])
      return folder
    },
    keepsTerminals: true,
    restart: async () => {
      // SIGTERM keeps the terminals running, as an update of a real server does.
      await serve.stop()
      serve = await start()
    },
    dispose: async () => {
      await serve.stop()
      await cleanupE2EDaemons(profile)
      // Kept for the workflow to upload when a test failed.
      if (process.env.ORCA_TEAM_E2E_LOGS) {
        mkdirSync(process.env.ORCA_TEAM_E2E_LOGS, { recursive: true })
        writeFileSync(path.join(process.env.ORCA_TEAM_E2E_LOGS, `${port}.log`), serve.stderr())
      }
      rmSync(scratch, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 })
    }
  }
}

async function containerServer(container: string): Promise<TeamServer> {
  const url = process.env.ORCA_TEAM_E2E_URL
  const password = process.env.ORCA_TEAM_E2E_OWNER_PASSWORD
  if (!url || !password) {
    throw new Error('ORCA_TEAM_E2E_URL and ORCA_TEAM_E2E_OWNER_PASSWORD belong to the container')
  }
  const shell = (script: string): Promise<string> =>
    run('docker', ['exec', '-u', 'orca', '-w', '/', container, 'sh', '-c', script])
  const script = readFileSync(path.join(__dirname, 'scripted-model.mjs')).toString('base64')
  /** The model that chats talk to; compose.journey.yaml in the workflow names this port. */
  const startModel = async (): Promise<void> => {
    await shell(`echo ${script} | base64 -d > /tmp/scripted-model.mjs`)
    const start = ['node', '/tmp/scripted-model.mjs', '9911']
    await run('docker', ['exec', '-d', '-u', 'orca', '-w', '/', container, ...start])
  }
  // A second one, for the next test file, finds the port taken and ends.
  await startModel()
  return {
    url,
    owner: { email: OWNER_EMAIL, password },
    shell,
    makeRepository: async (name) => {
      await shell(makeRepositoryScript(`/workspaces/${name}`, name))
      return `/workspaces/${name}`
    },
    keepsTerminals: false,
    restart: async () => {
      await run('docker', ['restart', container])
      await expect
        .poll(async () => (await answersInTeamMode(url)).setUp, { timeout: 90_000 })
        .toBe(true)
      await startModel()
    },
    // The workflow owns the container and prints its log.
    dispose: async () => {}
  }
}

export async function startTeamServer(): Promise<TeamServer> {
  const container = process.env.ORCA_TEAM_E2E_CONTAINER
  const server = await (container ? containerServer(container) : plainServer())
  await expect
    .poll(async () => (await answersInTeamMode(server.url)).teamMode, { timeout: 60_000 })
    .toBe(true)
  return server
}

/** The first owner. The container's owner is made inside it, because setup is allowed from there only. */
export async function setUpOwner(server: TeamServer): Promise<void> {
  if ((await answersInTeamMode(server.url)).setUp) {
    return
  }
  const response = await fetch(`${server.url}/team/api/setup-owner`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ ...server.owner, displayName: 'Olivia Owner' })
  })
  expect(response.status).toBe(201)
}
