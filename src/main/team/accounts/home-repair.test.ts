import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { repairHome, setRepairedCodexAccounts } from './home-repair'
import { preparePersonHome } from './team-homes'
import { mirrorTranscripts, stopFollowing } from './transcript-mirror'

const people = vi.hoisted(() => ({ root: '' }))

vi.mock('./account-launch', () => ({
  TEAM_ACCOUNT_ENV: 'ORCA_TEAM_ACCOUNT',
  areTeamAccountsEnabled: () => true,
  personHome: () => join(people.root, 'home'),
  personTmp: () => join(people.root, 'tmp')
}))
vi.mock('./team-homes', () => ({
  preparePersonHome: vi.fn(async () => {
    await mkdir(join(people.root, 'home/.orca'), { recursive: true })
    await mkdir(join(people.root, 'tmp'), { recursive: true })
    return { isNew: false }
  })
}))
vi.mock('./transcript-mirror', () => ({ mirrorTranscripts: vi.fn(), stopFollowing: vi.fn() }))

beforeEach(async () => {
  people.root = await mkdtemp(join(tmpdir(), 'team-home-'))
})
afterEach(async () => {
  await rm(people.root, { recursive: true, force: true })
})

it('sets a deleted home up again, once, before what is about to start there', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  setRepairedCodexAccounts(() => ['one'])
  const env = { ORCA_TEAM_ACCOUNT: '20002' }
  await repairHome({})
  expect(preparePersonHome).not.toHaveBeenCalled()

  await Promise.all([repairHome(env), repairHome(env)])
  expect(vi.mocked(preparePersonHome).mock.calls).toEqual([[20_002, ['one']]])
  expect(stopFollowing).toHaveBeenCalledWith(20_002)
  expect(mirrorTranscripts).toHaveBeenCalledWith(20_002)

  await rm(join(people.root, 'tmp'), { recursive: true })
  await repairHome(env)
  expect(preparePersonHome).toHaveBeenCalledTimes(2)
})
