import { afterEach, describe, expect, it } from 'vitest'
import type { TeamDeviceLink, TeamUser } from '../store/team-store-types'
import { TeamDirectory, setActiveTeamDirectory } from './team-directory'
import { denyTeamRpcCall } from './team-rpc-gate'

const user = (
  id: string,
  role: TeamUser['role'],
  status: TeamUser['status'] = 'active'
): TeamUser => ({
  id,
  email: `${id}@example.com`,
  displayName: id,
  gitName: null,
  gitEmail: null,
  role,
  status,
  hasPassword: true,
  createdAt: 0,
  updatedAt: 0,
  lastSignInAt: null
})

const link = (
  deviceId: string,
  userId: string,
  revokedAt: number | null = null
): TeamDeviceLink => ({
  deviceId,
  userId,
  label: null,
  linkedAt: 0,
  linkedBy: null,
  revokedAt
})

describe('team RPC gate', () => {
  afterEach(() => setActiveTeamDirectory(null))

  it('changes nothing when team mode is off', () => {
    expect(denyTeamRpcCall(['any'], 'terminalDaemon.setLimit', 'host-admin')).toBeNull()
  })

  it('refuses every call until the member directory has loaded', () => {
    setActiveTeamDirectory(new TeamDirectory())
    expect(denyTeamRpcCall(['device'], 'terminalDaemon.limit', 'workspace')).toContain('loading')
  })

  it('keeps members to workspace calls, admins and owner pairings unrestricted', () => {
    const directory = new TeamDirectory()
    directory.replace(
      [user('mem', 'member'), user('adm', 'admin')],
      [link('mem-device', 'mem'), link('adm-device', 'adm')]
    )
    setActiveTeamDirectory(directory)
    expect(denyTeamRpcCall(['mem-device'], 'terminalDaemon.limit', 'workspace')).toBeNull()
    expect(denyTeamRpcCall(['mem-device'], 'terminalDaemon.setLimit', 'host-admin')).toContain(
      'admins'
    )
    expect(denyTeamRpcCall(['mem-device'], 'accounts.add', 'accounts-admin')).toContain('admins')
    expect(denyTeamRpcCall(['adm-device'], 'terminalDaemon.setLimit', 'host-admin')).toBeNull()
    expect(denyTeamRpcCall(['paired-by-owner'], 'terminalDaemon.setLimit', 'host-admin')).toBeNull()
    // A device forked from a member's offer stays theirs.
    expect(denyTeamRpcCall(['new-key', 'mem-device'], 'settings.set', 'settings-write')).toContain(
      'admins'
    )
  })

  it("lets members use the server's shared connections, not change them", () => {
    const directory = new TeamDirectory()
    directory.replace(
      [user('mem', 'member'), user('adm', 'admin')],
      [link('mem-device', 'mem'), link('adm-device', 'adm')]
    )
    setActiveTeamDirectory(directory)
    for (const method of ['mcpServers.add', 'mcpServers.signOut', 'ssh.updateTarget']) {
      expect(denyTeamRpcCall(['mem-device'], method, 'workspace')).toContain('admins')
      expect(denyTeamRpcCall(['adm-device'], method, 'workspace')).toBeNull()
    }
    expect(denyTeamRpcCall(['mem-device'], 'mcpServers.list', 'workspace')).toBeNull()
    expect(denyTeamRpcCall(['mem-device'], 'ssh.listTargets', 'workspace')).toBeNull()
  })

  it('cuts off suspended or removed people and revoked devices entirely', () => {
    const directory = new TeamDirectory()
    directory.replace(
      [user('sus', 'admin', 'suspended'), user('gone', 'member', 'removed'), user('mem', 'member')],
      [link('sus-device', 'sus'), link('gone-device', 'gone'), link('old-device', 'mem', 5)]
    )
    setActiveTeamDirectory(directory)
    for (const deviceId of ['sus-device', 'gone-device', 'old-device']) {
      expect(denyTeamRpcCall([deviceId], 'terminalDaemon.limit', 'workspace')).toContain(
        'no longer'
      )
    }
  })
})
