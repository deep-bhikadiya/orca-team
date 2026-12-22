import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { publishServerTools, withPublishedTools } from './server-tools'

describe('publishServerTools', () => {
  const root = mkdtempSync(join(tmpdir(), 'orca-tools-'))
  afterEach(() => rmSync(root, { recursive: true, force: true }))

  it('copies the tools readable by all, follows changes, and copies nothing else', async () => {
    const data = join(root, 'data')
    const to = join(root, 'tools')
    const home = join(root, 'home')
    mkdirSync(join(home, '.codex'), { recursive: true })
    writeFileSync(join(home, '.codex', 'hooks.json'), '{}', { mode: 0o600 })
    writeFileSync(join(home, '.codex', 'auth.json'), 'private', { mode: 0o600 })
    mkdirSync(join(data, 'cli', 'bin'), { recursive: true, mode: 0o700 })
    mkdirSync(join(data, 'agent-hooks'), { mode: 0o700 })
    writeFileSync(join(data, 'cli', 'bin', 'orca'), 'one', { mode: 0o700 })
    writeFileSync(join(data, 'agent-hooks', 'endpoint.env'), 'port=1', { mode: 0o600 })
    writeFileSync(join(data, 'agent-hooks', 'last-status.db'), 'private', { mode: 0o600 })
    writeFileSync(join(data, 'orca-devices.json'), 'private', { mode: 0o600 })
    await publishServerTools(data, home, to)
    expect(statSync(join(to, 'cli', 'bin', 'orca')).mode & 0o777).toBe(0o755)
    expect(statSync(join(to, 'agent-hooks', 'endpoint.env')).mode & 0o777).toBe(0o644)
    expect(() => statSync(join(to, 'agent-hooks', 'last-status.db'))).toThrow()
    expect(() => statSync(join(to, 'orca-devices.json'))).toThrow()
    expect(readdirSync(join(to, 'server-home'))).toEqual(['codex-hooks.json'])
    writeFileSync(join(data, 'cli', 'bin', 'orca'), 'second')
    chmodSync(join(data, 'cli', 'bin', 'orca'), 0o700)
    await publishServerTools(data, home, to)
    expect(readFileSync(join(to, 'cli', 'bin', 'orca'), 'utf8')).toBe('second')
  })

  it('points paths at the copies', () => {
    expect(withPublishedTools('/d/cli/bin:/d/team.db:/usr/bin', '/d', '/t')).toBe(
      '/t/cli/bin:/d/team.db:/usr/bin'
    )
  })
})
