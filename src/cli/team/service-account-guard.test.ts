import { describe, expect, it } from 'vitest'
import {
  checkServiceAccountIsolation,
  groupNamesFor,
  type ServiceAccountFacts
} from './service-account-guard'

const facts = (overrides: Partial<ServiceAccountFacts> = {}): ServiceAccountFacts => ({
  platform: 'darwin',
  username: 'orca-agent',
  uid: 502,
  groups: ['staff', 'orca-team'],
  canRead: () => false,
  ...overrides
})

const env = {
  ORCA_TEAM_SERVICE_USER: 'orca-agent',
  ORCA_TEAM_PROTECTED_PATHS: '/Users/owner:/Users/owner/.cloudflared'
}

describe('service account isolation guard', () => {
  it('passes only for the named, unprivileged account that cannot read protected paths', () => {
    expect(checkServiceAccountIsolation(env, () => facts())).toBeNull()
  })

  it('refuses the owner account, root, admin group members and readable protected paths', () => {
    expect(checkServiceAccountIsolation(env, () => facts({ username: 'owner' }))).toContain(
      '"owner"'
    )
    expect(checkServiceAccountIsolation(env, () => facts({ uid: 0 }))).toContain('root')
    expect(
      checkServiceAccountIsolation(env, () => facts({ groups: ['staff', 'admin'] }))
    ).toContain('admin')
    expect(checkServiceAccountIsolation(env, () => facts({ groups: ['<unknown>'] }))).toContain(
      '<unknown>'
    )
    expect(
      checkServiceAccountIsolation(env, () =>
        facts({ canRead: (path) => path.endsWith('.cloudflared') })
      )
    ).toContain('/Users/owner/.cloudflared')
  })

  it('keeps stock behavior when no service account is configured', () => {
    expect(
      checkServiceAccountIsolation({}, () => facts({ username: 'owner', groups: ['admin'] }))
    ).toBeNull()
  })

  it('maps gids to names from /etc/group and keeps unknown gids visible', () => {
    expect(
      groupNamesFor([20, 80, 4242], '# c\nwheel:*:0:root\nstaff:*:20:root\nadmin:*:80:root\n')
    ).toEqual(['staff', 'admin', 'gid:4242'])
  })
})
