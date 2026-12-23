import { afterEach, describe, expect, it } from 'vitest'
import { TeamDirectory, setActiveTeamDirectory } from '../authz/team-directory'
import { withTeamTypist } from './team-typist'
import { personTypistOf } from '../../../shared/agent-session/journal/agent-journal-typed-by'
import type { TeamDeviceLink, TeamUser } from '../store/team-store-types'

afterEach(() => setActiveTeamDirectory(null))

describe('who wrote a prompt on a team server', () => {
  it('is the signed-in person, not the name their device claims', () => {
    const directory = new TeamDirectory()
    const mia: TeamUser = {
      id: 'u1',
      email: 'mia@example.com',
      displayName: 'Mia',
      gitName: null,
      gitEmail: null,
      role: 'member',
      status: 'active',
      hasPassword: true,
      createdAt: 0,
      updatedAt: 0,
      lastSignInAt: null
    }
    const link: TeamDeviceLink = {
      deviceId: 'd1',
      userId: 'u1',
      label: null,
      linkedAt: 0,
      linkedBy: null,
      revokedAt: null
    }
    directory.replace([mia], [link])
    setActiveTeamDirectory(directory)
    const claimed = {
      by: 'device',
      deviceId: 'd1',
      account: 'Olivia Owner',
      accountId: 'a9'
    } as const
    const typedBy = withTeamTypist(claimed, { kind: 'paired-device', deviceId: 'd1' })
    expect(personTypistOf(typedBy)).toEqual({ name: 'Mia', accountId: 'team:u1', team: true })
  })
})
