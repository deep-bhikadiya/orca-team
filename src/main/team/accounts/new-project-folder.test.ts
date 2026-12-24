import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Repo } from '../../../shared/repository/repo-types'
import type { RuntimeStore } from '../../runtime/construction/runtime-store-contract'
import { RuntimeRepositoryRegistrationController } from '../../runtime/repositories/runtime-repository-registration-controller'

const platform = process.platform
const mask = process.umask()
let base: string
let projects: string

beforeEach(() => {
  base = realpathSync(mkdtempSync(join(tmpdir(), 'orca-new-project-folder-')))
  projects = join(base, 'projects')
  mkdirSync(join(base, 'orca-team'))
  writeFileSync(
    join(base, 'orca-team', 'folder-accounts.json'),
    JSON.stringify({ helper: '/helper', folders: [] })
  )
  vi.stubEnv('ORCA_TEAM_ACCOUNTS', '1')
  vi.stubEnv('ORCA_USER_DATA_PATH', base)
  vi.stubEnv('ORCA_CHILD_PROCESS_WORKER_DISABLED', '1')
  for (const who of ['AUTHOR', 'COMMITTER']) {
    vi.stubEnv(`GIT_${who}_NAME`, 'Mia')
    vi.stubEnv(`GIT_${who}_EMAIL`, 'mia@example.com')
  }
  Object.defineProperty(process, 'platform', { value: 'linux' })
  // On the server, a folder made among everyone's projects gets its rights from their folder's access list,
  // not from this mask. Without a mask it comes out just as open.
  process.umask(0)
  mkdirSync(projects)
})
afterEach(() => {
  process.umask(mask)
  Object.defineProperty(process, 'platform', { value: platform })
  vi.unstubAllEnvs()
  rmSync(base, { recursive: true, force: true })
})

function projectList(): RuntimeRepositoryRegistrationController {
  const repos: Repo[] = []
  const store = {
    getRepos: () => repos,
    getRepo: (id: string) => repos.find((repo) => repo.id === id),
    addRepo: (repo: Repo) => repos.push(repo),
    getSettings: () => ({ workspaceDir: join(base, 'workspaces'), nestWorkspaces: false })
  }
  return new RuntimeRepositoryRegistrationController({
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: making a project reaches only these store members.
    getStore: () => store as unknown as RuntimeStore,
    invalidateResolvedWorktrees: () => {},
    invalidateWorktreeScan: () => {},
    notifyReposChanged: () => {}
  })
}

it.skipIf(platform === 'win32')(
  'makes a new project in a folder that nobody else can write in, so that Git starts there',
  async () => {
    const path = join(projects, 'notes')
    const made = await projectList().create(projects, 'notes', 'git')
    expect(made).toMatchObject({ repo: { path, kind: 'git' } })
    expect(statSync(path).mode & 0o777).toBe(0o755)
    const saved = execFileSync('git', ['log', '--format=%an'], { cwd: path, encoding: 'utf8' })
    expect(saved).toBe('Mia\n')
  }
)
