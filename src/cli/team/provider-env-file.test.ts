import { describe, expect, it } from 'vitest'
import { loadTeamProviderEnv } from './provider-env-file'

const file = [
  '# shared server keys',
  'export ANTHROPIC_API_KEY="sk-ant-test"',
  "OPENAI_API_KEY='sk-openai-test'",
  'PATH=/tmp/evil',
  'CODEX_API_KEY='
].join('\n')

const io = (mode: number, uid = 501) => ({
  stat: () => ({ mode, uid }),
  read: () => file,
  uid: 501
})

describe('team provider env file', () => {
  it('loads only allowlisted provider keys and never overrides existing env', () => {
    const env: NodeJS.ProcessEnv = { ORCA_TEAM_PROVIDER_ENV_FILE: '/x', OPENAI_API_KEY: 'mine' }
    const result = loadTeamProviderEnv(env, io(0o100600))
    expect(result).toEqual({
      ok: true,
      loaded: ['ANTHROPIC_API_KEY'],
      skipped: ['OPENAI_API_KEY', 'PATH']
    })
    expect(env.ANTHROPIC_API_KEY).toBe('sk-ant-test')
    expect(env.OPENAI_API_KEY).toBe('mine')
    expect(env.PATH).toBeUndefined()
  })

  it('refuses files other users can read or that another account owns', () => {
    const env = { ORCA_TEAM_PROVIDER_ENV_FILE: '/x' }
    expect(loadTeamProviderEnv({ ...env }, io(0o100644)).ok).toBe(false)
    expect(loadTeamProviderEnv({ ...env }, io(0o100600, 0)).ok).toBe(false)
  })
})
