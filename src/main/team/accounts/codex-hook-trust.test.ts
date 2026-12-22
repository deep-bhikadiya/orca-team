import { describe, expect, it } from 'vitest'
import { withCodexHookTrust } from './codex-hook-trust'

const state = (path: string, hash: string): string =>
  `[hooks.state."${path}:stop:0:0"]\nenabled = true\ntrusted_hash = "${hash}"\n`

describe('withCodexHookTrust', () => {
  const server = `[mcp_servers.private]\ntoken = "secret"\n\n${state('/home/orca/.codex/hooks.json', 'new')}\n${state('/elsewhere/hooks.json', 'other')}`
  const next = (own: string): string =>
    withCodexHookTrust(own, server, '/home/orca', '/people/2/home')

  it('brings the trust in the hooks and no other setting of the server', () => {
    expect(next('')).toBe(state('/people/2/home/.codex/hooks.json', 'new'))
  })

  it("replaces old trust, keeps the person's own settings, and then changes nothing", () => {
    const mine = `model = "x"\n\n${state('/people/2/home/.codex/hooks.json', 'old')}\n${state('/mine/hooks.json', 'mine')}\n[tui]\ntheme = "y"\n`
    const once = next(mine)
    expect(once).not.toContain('"old"')
    expect(once).toContain('model = "x"')
    expect(once).toContain(state('/mine/hooks.json', 'mine'))
    expect(once).toContain('[tui]\ntheme = "y"')
    expect(next(once)).toBe(once)
  })
})
