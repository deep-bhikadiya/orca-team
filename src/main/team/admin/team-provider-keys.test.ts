import { afterEach, expect, it } from 'vitest'
import { OrcaRuntimeService } from '../../runtime/orca-runtime'
import { RpcDispatcher } from '../../runtime/rpc/dispatcher'
import { TeamDirectory, setActiveTeamDirectory } from '../authz/team-directory'
import type { TeamDeviceLink, TeamUser } from '../store/team-store-types'
import { TEAM_ADMIN_METHODS } from './team-admin-methods'
import { teamProviderKeys } from './team-provider-keys'

afterEach(() => setActiveTeamDirectory(null))

it('names the provider keys the server has and never their values', () => {
  const keys = teamProviderKeys({ ANTHROPIC_API_KEY: 'sk-test-value', OPENAI_API_KEY: ' ' })
  expect(keys).toEqual({ claude: 'ANTHROPIC_API_KEY', codex: null })
})

it('does not tell a member', async () => {
  const member: TeamUser = {
    id: 'mem',
    email: 'mem@example.com',
    displayName: 'Mem',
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
    deviceId: 'mem-device',
    userId: 'mem',
    label: null,
    linkedAt: 0,
    linkedBy: null,
    revokedAt: null
  }
  const directory = new TeamDirectory()
  directory.replace([member], [link])
  setActiveTeamDirectory(directory)
  const dispatcher = new RpcDispatcher({
    runtime: new OrcaRuntimeService(),
    methods: TEAM_ADMIN_METHODS
  })
  const answer = await dispatcher.dispatch(
    { id: '1', authToken: '', method: 'team.providerKeys' },
    {
      callerScope: {
        kind: 'runtime-paired',
        grants: ['desktop-control'],
        teamDeviceIds: ['mem-device']
      }
    }
  )
  expect(answer).toMatchObject({ ok: false, error: { message: expect.stringContaining('admins') } })
})
