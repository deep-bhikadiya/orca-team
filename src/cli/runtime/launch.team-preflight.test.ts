// `orca serve` must not start the server under the wrong account, nor without the team's shared keys.
// These tests run the real command function. The "server" it starts is a script that notes its environment.
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { serveOrcaApp } from './launch'

// The account check and the script need a POSIX system; the team server runs on Linux and macOS.
describe.skipIf(process.platform === 'win32')('orca serve for a team', () => {
  let folder = ''
  let started = ''
  let said = ''

  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), 'orca-team-serve-'))
    started = join(folder, 'started')
    said = ''
    const server = join(folder, 'server')
    writeFileSync(server, `#!/bin/sh\nenv > '${started}'\n`)
    chmodSync(server, 0o755)
    vi.spyOn(process.stderr, 'write').mockImplementation((text) => {
      said += String(text)
      return true
    })
    vi.stubEnv('ORCA_APP_EXECUTABLE', server)
    vi.stubEnv('ORCA_SERVE_RUNTIME', 'electron')
    vi.stubEnv('ORCA_USER_DATA_PATH', join(folder, 'profile'))
    vi.stubEnv('ORCA_TEAM_SERVICE_USER', undefined)
    vi.stubEnv('ORCA_TEAM_PROVIDER_ENV_FILE', undefined)
    vi.stubEnv('ANTHROPIC_API_KEY', undefined)
  })
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllEnvs()
    rmSync(folder, { recursive: true, force: true })
  })

  function keysFile(mode: number): string {
    const file = join(folder, 'keys')
    writeFileSync(file, 'ANTHROPIC_API_KEY=made-up-key\nSOMETHING_ELSE=stays-out\n')
    chmodSync(file, mode)
    return file
  }

  it('starts nothing when it runs as another account than the one it was given', async () => {
    vi.stubEnv('ORCA_TEAM_SERVICE_USER', 'not-this-account')
    expect(await serveOrcaApp({ json: true })).toBe(78)
    expect(said).toContain(
      'orca serve: Orca Team must run as the service account "not-this-account"'
    )
    expect(existsSync(started)).toBe(false)
  })

  it('starts nothing when others on the computer can read the shared keys', async () => {
    vi.stubEnv('ORCA_TEAM_PROVIDER_ENV_FILE', keysFile(0o644))
    expect(await serveOrcaApp({ json: true })).toBe(78)
    expect(said).toContain('must not be readable by other users')
    expect(existsSync(started)).toBe(false)
  })

  it('gives the server the shared AI keys, and nothing else from their file', async () => {
    vi.stubEnv('ORCA_TEAM_PROVIDER_ENV_FILE', keysFile(0o600))
    expect(await serveOrcaApp({ json: true })).toBe(0)
    const environment = readFileSync(started, 'utf8').split('\n')
    expect(environment).toContain('ANTHROPIC_API_KEY=made-up-key')
    expect(environment.filter((line) => line.startsWith('SOMETHING_ELSE'))).toEqual([])
  })
})
