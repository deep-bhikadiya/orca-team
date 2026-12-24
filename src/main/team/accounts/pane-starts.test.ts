// With separate accounts, every new terminal and every reconnect goes through upstream's pane start. It has
// to name the person who asked, and to ready the folder and the home before anything runs in them.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { runWithActiveRpcCaller } from '../../runtime/rpc/callers/active-call'
import { spawnInAdmittedPane } from '../../runtime/terminal/launch/runtime-pane-admission'
import { setTeamSessionEnv } from '../attribution/team-attribution'
import { TeamDirectory, setActiveTeamDirectory } from '../authz/team-directory'
import type { TeamUser } from '../store/team-store-types'
import { setReadyFolder } from './ready-folder'

const { steps } = vi.hoisted(() => ({ steps: new Array<string>() }))
vi.mock('./home-repair', () => ({
  repairHome: async (env?: Record<string, string>) => {
    steps.push(`home of ${env?.ORCA_TEAM_ACCOUNT}`)
  }
}))

const platform = process.platform
const user = (id: string, displayName: string, role: TeamUser['role']): TeamUser => ({
  id,
  email: `${id}@example.com`,
  displayName,
  gitName: null,
  gitEmail: null,
  role,
  status: 'active',
  hasPassword: true,
  createdAt: 0,
  updatedAt: 0,
  lastSignInAt: null
})
const laptop = (userId: string, revokedAt: number | null) => ({
  deviceId: `${userId}-laptop`,
  userId,
  label: null,
  linkedAt: 0,
  linkedBy: null,
  revokedAt
})

beforeEach(() => {
  steps.length = 0
  vi.stubEnv('ORCA_TEAM_ACCOUNTS', '1')
  Object.defineProperty(process, 'platform', { value: 'linux' })
  const directory = new TeamDirectory()
  directory.replace(
    [user('olivia', 'Olivia', 'owner'), user('mia', 'Mia', 'member'), user('ben', 'Ben', 'member')],
    [laptop('mia', null), laptop('ben', 1)]
  )
  setActiveTeamDirectory(directory)
  setTeamSessionEnv(({ id }) => ({ ORCA_TEAM_ACCOUNT: id === 'mia' ? '20002' : '20001' }))
  setReadyFolder(async (folder) => void steps.push(`folder ${folder}`))
})
afterEach(() => {
  setReadyFolder(null)
  setTeamSessionEnv(null)
  setActiveTeamDirectory(null)
  Object.defineProperty(process, 'platform', { value: platform })
  vi.unstubAllEnvs()
})

const WAYS: [string, Partial<Parameters<typeof spawnInAdmittedPane>[2]>][] = [
  ['a new terminal', {}],
  ['a terminal without a tab', { persistHostSessionBinding: false }],
  ['a reconnect to a terminal', { paneSpawnOperation: { mustExist: true } }]
]

describe.each(WAYS)('%s', (_name, how) => {
  const startFrom = (deviceId: string) => {
    const started: Record<string, string>[] = []
    const spawn = async ({ env = {} }: { env?: Record<string, string> }) => {
      steps.push('start')
      started.push(env)
      return { id: 'pty-1' }
    }
    const pane = {
      worktreeId: 'app::/work/app',
      tabId: 'tab-1',
      leafId: '00000000-0000-4000-8000-000000000001',
      cols: 80,
      rows: 24,
      cwd: '/work/app',
      // What a changed app could send, to be somebody else.
      env: { ORCA_TEAM_ACCOUNT: '20001', GIT_AUTHOR_NAME: 'Olivia' }
    }
    const result = runWithActiveRpcCaller({ kind: 'paired-device', deviceId }, () =>
      spawnInAdmittedPane(null, { spawn }, { ...pane, ...how })
    )
    return { result, started }
  }

  it('starts as the person who asked, once the folder and their home are ready', async () => {
    const { result, started } = startFrom('mia-laptop')
    await result
    expect(steps).toEqual(['folder /work/app', 'home of 20002', 'start'])
    expect(started).toEqual([
      expect.objectContaining({ ORCA_TEAM_ACCOUNT: '20002', GIT_AUTHOR_NAME: 'Mia' })
    ])
  })

  it('never starts for someone who is signed out', async () => {
    const { result } = startFrom('ben-laptop')
    await expect(result).rejects.toThrow('Only a signed-in person can start this here.')
    expect(steps).not.toContain('start')
  })
})
