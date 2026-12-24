import { mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPtySubprocess } from '../../daemon/pty-subprocess/pty-subprocess'
import { LocalPtyProvider } from '../../providers/local-pty/local-pty-provider'

type Started = { file: string; args: string[]; env: Record<string, string | undefined> }

/** What reached the programs that open a terminal. A person's account can't be used on a test machine. */
const { started, open } = vi.hoisted(() => {
  const started: Started[] = []
  const nothing = { dispose: () => {} }
  const open = (file: string, args: string[], options: { env?: Started['env'] }) => {
    started.push({ file, args, env: { ...options.env } })
    return {
      pid: 0,
      process: 'bash',
      onData: () => nothing,
      onExit: () => nothing,
      on: () => {},
      write: () => {},
      resize: () => {},
      resume: () => {},
      pause: () => {},
      kill: () => {},
      destroy: () => {}
    }
  }
  return { started, open }
})
vi.mock('node-pty', () => ({ spawn: open }))
vi.mock('../../pty/rust-pty-host/rust-pty-host-client', () => ({
  RustPtyHostClient: class {
    isClosed = false
    isDetachedHost = false
    ping = async () => true
    spawnPty = async (...launch: Parameters<typeof open>) => open(...launch)
  }
}))

const folder = realpathSync(mkdtempSync(join(tmpdir(), 'orca-terminals-as-person-')))
const platform = process.platform
const terminal = { cols: 80, rows: 24, cwd: folder, shellOverride: '/bin/bash' }

const daemon = (env: Record<string, string>) =>
  createPtySubprocess({ ...terminal, sessionId: 'terminal', env })
/** What starts new terminals when the server takes over a daemon that can't start any more. */
const withoutDaemon = (env: Record<string, string>) =>
  new LocalPtyProvider().spawn({ ...terminal, env })

beforeEach(() => {
  started.length = 0
  vi.stubEnv('ORCA_TEAM_ACCOUNTS', '1')
  // Without it nothing is copied to the people's tools, a folder that only the server has.
  vi.stubEnv('ORCA_USER_DATA_PATH', '')
  // Any program will do: the client that would talk to it is replaced above.
  vi.stubEnv('ORCA_TERMINAL_HOST_BIN', process.execPath)
  Object.defineProperty(process, 'platform', { value: 'linux' })
})
afterEach(() => {
  Object.defineProperty(process, 'platform', { value: platform })
  vi.unstubAllEnvs()
})
afterAll(() => rmSync(folder, { recursive: true, force: true }))

describe.skipIf(platform === 'win32').each([
  ['the terminal daemon and its host program', daemon, '1'],
  ['the terminal daemon and node-pty', daemon, '0'],
  ['the server itself and its host program', withoutDaemon, '1'],
  ['the server itself and node-pty', withoutDaemon, '0']
])('a terminal started by %s', (_by, start, useHostProgram) => {
  beforeEach(() => vi.stubEnv('ORCA_USE_RUST_PTY_HOST', useHostProgram))
  const own = { ORCA_CODEX_ISOLATE: '0', HOME: '/home/orca' }

  it("runs under its person's account, in their home", async () => {
    await start({ ...own, ORCA_TEAM_ACCOUNT: '20002' })
    expect(started).toHaveLength(1)
    const [{ file, args, env }] = started
    expect([file, ...args]).toEqual([
      '/usr/local/lib/orca-team/orca-as',
      '20002',
      '--',
      '/bin/bash',
      '-l'
    ])
    expect(env).toMatchObject({ HOME: '/home/orca/people/20002/home', USER: 'p20002' })
    expect(env).not.toHaveProperty('ORCA_TEAM_ACCOUNT')
  })

  it('does not start when nobody is named, rather than run as the server', async () => {
    await expect(start(own)).rejects.toThrow('does not know whose account to use')
    expect(started).toEqual([])
  })
})
