import { describe, expect, it } from 'vitest'
import { parseTrustedProxies } from './team-trusted-proxies'

describe('team trusted proxies', () => {
  it('trusts only this machine until a proxy is named', () => {
    const trusted = parseTrustedProxies(undefined)
    expect(trusted('127.0.0.1')).toBe(true)
    expect(trusted('::ffff:127.0.0.1')).toBe(true)
    expect(trusted('172.30.68.1')).toBe(false)
    expect(trusted(undefined)).toBe(false)
  })

  it('trusts exactly the named proxies, and then no longer loopback', () => {
    const trusted = parseTrustedProxies('172.30.68.1, fd00:1::/64')
    expect(trusted('::ffff:172.30.68.1')).toBe(true)
    expect(trusted('fd00:1::9')).toBe(true)
    expect(trusted('172.30.68.2')).toBe(false)
    expect(trusted('127.0.0.1')).toBe(false)
  })

  it('refuses entries that are malformed or would trust everyone', () => {
    for (const bad of ['proxy.local', '10.0.0.0/33', '0.0.0.0/0', '10.0.0.0/', '10.0.0.1/8/8']) {
      expect(() => parseTrustedProxies(bad)).toThrow(bad)
    }
  })
})
