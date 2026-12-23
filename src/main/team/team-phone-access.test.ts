import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { LOCAL_EXECUTION_HOST_ID } from '../../shared/execution-host/execution-host'
import { OrcaRuntimeService } from '../runtime/orca-runtime'
import { STATUS_METHODS } from '../runtime/rpc/methods/host-management/status'
import { setTeamDeviceLookup } from './authz/team-device-ids'
import { TeamDirectory, setActiveTeamDirectory } from './authz/team-directory'
import { TeamRuntimeRpcServer } from './team-runtime-rpc-server'
import type { TeamUser } from './store/team-store-types'

afterEach(() => {
  setActiveTeamDirectory(null)
  setTeamDeviceLookup(() => undefined)
})

const person = (id: string, role: TeamUser['role']): TeamUser => ({
  id,
  role,
  email: `${id}@example.com`,
  displayName: id,
  gitName: null,
  gitEmail: null,
  status: 'active',
  hasPassword: true,
  createdAt: 0,
  updatedAt: 0,
  lastSignInAt: null
})

it("refuses the phone of a member's computer, also for calls to another host, and lets an admin's in", async () => {
  const server = new TeamRuntimeRpcServer({
    runtime: new OrcaRuntimeService(),
    methods: STATUS_METHODS,
    userDataPath: mkdtempSync(join(tmpdir(), 'team-phone-access-'))
  })
  server['loadPairingIdentity']()
  const directory = new TeamDirectory()
  directory.replace([person('mem', 'member'), person('adm', 'admin')], [])
  setActiveTeamDirectory(directory)
  setTeamDeviceLookup((deviceId) => server.pairedDevice(deviceId))

  const answerTo = async (user: TeamUser, executionHost?: string): Promise<string> => {
    const computer = server['deviceRegistry']!.addDevice(`${user.id} computer`, 'runtime')
    directory.noteLink(computer.deviceId, user)
    const { devices } = server['syncDelegatedMobileDevices'](computer.deviceId, [
      { phoneKey: 'phone', name: 'Phone' }
    ])
    const answers: string[] = []
    await server['handleWebSocketMessage'](
      JSON.stringify({
        id: '1',
        method: 'status.get',
        deviceToken: devices[0]!.token,
        ...(executionHost ? { executionHost } : {})
      }),
      (response) => void answers.push(response),
      () => {}
    )
    return answers.join()
  }
  expect(await answerTo(person('adm', 'admin'))).toContain('"ok":true')
  expect(await answerTo(person('mem', 'member'))).toContain('Phones of team members')
  expect(await answerTo(person('mem', 'member'), 'runtime:other')).toContain(
    'Phones of team members'
  )
  expect(await answerTo(person('mem', 'member'), LOCAL_EXECUTION_HOST_ID)).toContain(
    'Phones of team members'
  )
})
