import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { runWithActiveRpcCaller } from '../../runtime/rpc/callers/active-call'
import { setTeamSessionEnv, withTeamAttribution } from '../attribution/team-attribution'
import { TeamDirectory, setActiveTeamDirectory } from '../authz/team-directory'
import type { TeamUser } from '../store/team-store-types'
import { writeFolderAccounts } from './folder-account-list'
import { packageStores } from './package-stores'
import { projectChatEnv, setProjectChats } from './project-chats'

vi.mock('./chat-folder', () => ({ openChatFolder: async () => {} }))

const platform = process.platform
const owner: TeamUser = {
  id: 'mia',
  email: 'mia@example.com',
  displayName: 'Mia',
  gitName: null,
  gitEmail: null,
  role: 'owner',
  status: 'active',
  hasPassword: true,
  createdAt: 0,
  updatedAt: 0,
  lastSignInAt: null
}
let base: string

beforeEach(async () => {
  base = await realpath(await mkdtemp(join(tmpdir(), 'orca-package-stores-')))
  vi.stubEnv('ORCA_TEAM_ACCOUNTS', '1')
  vi.stubEnv('ORCA_USER_DATA_PATH', base)
  Object.defineProperty(process, 'platform', { value: 'linux' })
  const directory = new TeamDirectory()
  directory.replace([owner], [], [])
  setActiveTeamDirectory(directory)
  setTeamSessionEnv(() => ({}))
})
afterEach(async () => {
  Object.defineProperty(process, 'platform', { value: platform })
  vi.unstubAllEnvs()
  setActiveTeamDirectory(null)
  setTeamSessionEnv(null)
  setProjectChats(null)
  await rm(base, { recursive: true, force: true })
})

it("gives terminals and chats in a project, also in its worktrees, the project's one pnpm store", async () => {
  const [app, tree, site] = [join(base, 'app'), join(base, 'tree'), join(base, 'site')]
  await mkdir(join(app, '.git'), { recursive: true })
  await writeFile(join(app, 'pnpm-lock.yaml'), '')
  await mkdir(tree)
  await writeFile(join(tree, '.git'), `gitdir: ${app}/.git/worktrees/tree`)
  await mkdir(join(site, '.git'), { recursive: true })
  const accounts = new Map([
    ['app', 30_001],
    ['site', 30_002]
  ])
  const stores = await packageStores(
    [
      { project: 'app', path: tree, own: false },
      { project: 'app', path: app, own: true },
      { project: 'site', path: site, own: true }
    ],
    (project) => accounts.get(project)
  )
  const folders = [app, tree, site].map((path) => ({
    path,
    account: path === site ? 30_002 : 30_001
  }))
  await writeFolderAccounts(base, folders, stores)

  const store = join(app, '.git/orca-pnpm-store')
  const own = { pnpm_config_store_dir: store, npm_config_store_dir: store }
  const terminal = (cwd: string, env?: Record<string, string>) =>
    runWithActiveRpcCaller({ kind: 'desktop' }, () => withTeamAttribution({ cwd, env })).env
  expect(terminal(join(tree, 'src'))).toMatchObject(own)
  setProjectChats({
    projectOf: () => 'app',
    accountFor: async () => 30_001,
    githubEnv: async () => ({})
  })
  expect(await projectChatEnv('chat')).toMatchObject(own)
  // Whoever set one themselves keeps it, and npm would warn of a setting it doesn't know.
  expect(terminal(app, { npm_config_store_dir: '/mine' })?.npm_config_store_dir).toBe('/mine')
  expect(terminal(site)).toMatchObject({
    pnpm_config_store_dir: join(site, '.git/orca-pnpm-store')
  })
  expect(terminal(site)).not.toHaveProperty('npm_config_store_dir')
  expect(terminal(base)).not.toHaveProperty('pnpm_config_store_dir')
})
