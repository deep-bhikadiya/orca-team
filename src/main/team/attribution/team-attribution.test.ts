import { afterEach, describe, expect, it } from 'vitest'
import { runWithActiveRpcCaller } from '../../runtime/rpc/callers/active-call'
import type { TeamUser } from '../store/team-store-types'
import { TeamDirectory, setActiveTeamDirectory } from '../authz/team-directory'
import { withTeamAttribution } from './team-attribution'

const person = (id: string, role: TeamUser['role'], extra: Partial<TeamUser> = {}): TeamUser => ({
  id,
  email: `${id}@example.com`,
  displayName: id.toUpperCase(),
  gitName: null,
  gitEmail: null,
  role,
  status: 'active',
  hasPassword: true,
  createdAt: 0,
  updatedAt: 0,
  lastSignInAt: null,
  ...extra
})

describe('team attribution', () => {
  afterEach(() => setActiveTeamDirectory(null))

  function directory(): TeamDirectory {
    const value = new TeamDirectory()
    value.replace(
      [
        person('owner', 'owner'),
        person('ana', 'member', { gitName: 'Ana B', gitEmail: 'ana@users.noreply.github.com' })
      ],
      [
        {
          deviceId: 'ana-offer',
          userId: 'ana',
          label: null,
          linkedAt: 0,
          linkedBy: null,
          revokedAt: null
        }
      ]
    )
    setActiveTeamDirectory(value)
    return value
  }

  it("stamps the calling member's git identity over anything the client sent", () => {
    const value = directory()
    value.noteDeviceIds(['ana-browser', 'ana-offer', undefined])
    const spawned = runWithActiveRpcCaller({ kind: 'paired-device', deviceId: 'ana-browser' }, () =>
      withTeamAttribution({ env: { GIT_AUTHOR_NAME: 'Someone Else', KEEP: '1' } })
    )
    expect(spawned.env).toMatchObject({
      KEEP: '1',
      GIT_AUTHOR_NAME: 'Ana B',
      GIT_COMMITTER_EMAIL: 'ana@users.noreply.github.com',
      ORCA_TEAM_USER_ID: 'ana'
    })
  })

  it('names the owner for local and old-style pairings, and nobody when team mode is off', () => {
    directory()
    const local = runWithActiveRpcCaller({ kind: 'desktop' }, () =>
      withTeamAttribution<{ env?: Record<string, string> }>({})
    )
    expect(local.env?.GIT_AUTHOR_EMAIL).toBe('owner@example.com')
    const paired = runWithActiveRpcCaller({ kind: 'paired-device', deviceId: 'legacy' }, () =>
      withTeamAttribution<{ env?: Record<string, string> }>({})
    )
    expect(paired.env?.ORCA_TEAM_USER_ID).toBe('owner')
    setActiveTeamDirectory(null)
    expect(withTeamAttribution({ env: { A: '1' } })).toEqual({ env: { A: '1' } })
  })
})
