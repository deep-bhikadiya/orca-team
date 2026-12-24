import { mkdtemp, mkdir, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ProgramAccounts } from './program-accounts'

let userDataPath: string

beforeEach(async () => {
  userDataPath = await mkdtemp(join(tmpdir(), 'program-accounts-'))
  await mkdir(join(userDataPath, 'orca-team'))
  vi.stubEnv('ORCA_TEAM_ACCOUNTS', '1')
  vi.stubEnv('ORCA_TEAM_OWN_VIEW', '1')
  vi.stubEnv('ORCA_USER_DATA_PATH', userDataPath)
  vi.spyOn(process, 'platform', 'get').mockReturnValue('linux')
})

afterEach(async () => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
  await rm(userDataPath, { recursive: true })
})

it('writes a new list and new views that come at the same moment one after the other', async () => {
  const programs = new ProgramAccounts(
    { userDataPath, directory: { activeUserIdsFor: () => [], user: () => undefined } },
    new Map(),
    new Map([['shop', 30_001]]),
    () => ['/home/orca/orca/projects/shop']
  )
  const list = (path: string) => programs.list([{ path, account: 30_001 }], [])
  await list('/before')
  await Promise.all([programs.updateViews(), list('/after'), programs.updateViews()])
  const text = await readFile(join(userDataPath, 'orca-team', 'folder-accounts.json'), 'utf8')
  const saved = JSON.parse(text)
  expect(saved.folders[0].path).toBe('/after')
  expect(saved.views['30001']).toContain('/home/orca/orca/projects/shop')
})
