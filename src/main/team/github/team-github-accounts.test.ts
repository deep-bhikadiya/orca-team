import { execFileSync } from 'node:child_process'
import { describe, expect, it } from 'vitest'
import { teamGithubEnv } from './team-github-accounts'

function credentialFill(env: Record<string, string>): string {
  try {
    return execFileSync('git', ['credential', 'fill'], {
      input: 'protocol=https\nhost=github.com\n\n',
      env: { PATH: process.env.PATH ?? '', HOME: '/nonexistent', ...env },
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'pipe']
    })
  } catch (error) {
    const stderr =
      typeof error === 'object' && error !== null && 'stderr' in error ? error.stderr : error
    return `failed: ${String(stderr)}`
  }
}

describe('team GitHub session environment', () => {
  it("hands git the person's own token and nobody else's", () => {
    const env = teamGithubEnv(
      { id: 'ana', role: 'member' },
      { login: 'ana', token: 'ghp_anas_token' },
      '/tmp/none'
    )
    expect(env).toMatchObject({ GH_TOKEN: 'ghp_anas_token', GH_CONFIG_DIR: '/tmp/none' })
    expect(credentialFill(env ?? {})).toContain('password=ghp_anas_token')
  })

  it('refuses instead of falling back to the server account when a member has not connected', () => {
    const env = teamGithubEnv({ id: 'bo', role: 'member' }, undefined, '/tmp/none')
    expect(env?.GH_TOKEN).toBe('')
    const filled = credentialFill(env ?? {})
    expect(filled).not.toContain('password=')
    expect(filled).toContain('Connect your GitHub account')
  })

  it("leaves the owner's own server setup alone when they have not connected", () => {
    expect(teamGithubEnv({ id: 'owner', role: 'owner' }, undefined, '/tmp/none')).toBeNull()
  })
})
