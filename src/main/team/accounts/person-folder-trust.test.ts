import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { trustFolderAsPerson } from './person-folder-trust'

const at = vi.hoisted(() => {
  const ran: string[] = []
  return { root: '', accounts: true, ran }
})

vi.mock('./account-launch', () => ({
  ORCA_AS: 'orca-as',
  TEAM_ACCOUNT_ENV: 'ORCA_TEAM_ACCOUNT',
  get SERVER_HOME() {
    return at.root
  },
  get PROJECT_ROOTS() {
    return [at.root]
  },
  get PROJECT_SHELVES() {
    return [join(at.root, 'projects')]
  },
  areTeamAccountsEnabled: () => at.accounts,
  personHome: (uid: string) => join(at.root, 'people', uid),
  personLaunch: (launch: object) => launch
}))
// The scripts run for real, as whoever runs the tests.
vi.mock('./account-commands', () => ({
  runAccountCommand: async (_file: string, [uid, , ...command]: string[], input = '') => {
    at.ran.push(uid)
    return execFileSync(command[0], command.slice(1), { input, encoding: 'utf8', stdio: 'pipe' })
  }
}))

const env = { ORCA_TEAM_ACCOUNT: '20002' }
const home = (): string => join(at.root, 'people/20002')
const project = (): string => join(at.root, 'projects/app')

beforeEach(async () => {
  Object.assign(at, { accounts: true, ran: [] })
  at.root = await realpath(await mkdtemp(join(tmpdir(), 'person-trust-')))
  await mkdir(join(home(), '.codex'), { recursive: true })
  execFileSync('git', ['init', '-q', project()])
  const git = ['-C', project(), '-c', 'user.name=t', '-c', 'user.email=t@example.com']
  execFileSync('git', [...git, 'commit', '-q', '--allow-empty', '-m', 'first'])
  execFileSync('git', [...git, 'worktree', 'add', '-q', join(at.root, 'workspaces/run-1')])
})
afterEach(async () => {
  await rm(at.root, { recursive: true, force: true })
})

it("trusts a run's worktree and its project in the person's own Claude settings, and keeps the rest", async () => {
  const settings = join(home(), '.claude.json')
  await writeFile(settings, '{"theme":"dark","projects":{"/other":{"allowedTools":["x"]}}}')
  expect(await trustFolderAsPerson('claude', join(at.root, 'workspaces/run-1'), env)).toBe(true)
  expect(JSON.parse(await readFile(settings, 'utf8'))).toEqual({
    theme: 'dark',
    projects: {
      '/other': { allowedTools: ['x'] },
      [join(at.root, 'workspaces/run-1')]: { hasTrustDialogAccepted: true },
      [project()]: { hasTrustDialogAccepted: true }
    }
  })
  expect(at.ran).toEqual(['20002'])
})

it("trusts the project in the person's own Codex settings", async () => {
  const settings = join(home(), '.codex/config.toml')
  await writeFile(settings, 'model = "x"\n')
  await trustFolderAsPerson('codex', project(), env)
  const text = await readFile(settings, 'utf8')
  expect(text).toContain('model = "x"')
  expect(text).toContain(`[projects."${project()}"]\ntrust_level = "trusted"`)
})

it('leaves settings that Claude is changing alone, and lets it ask', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  const settings = join(home(), '.claude.json')
  await writeFile(settings, '{}')
  await mkdir(`${settings}.lock`)
  expect(await trustFolderAsPerson('claude', project(), env)).toBe(true)
  expect(await readFile(settings, 'utf8')).toBe('{}')
  expect(warn).toHaveBeenCalledOnce()
})

it("never trusts the folder of everyone's projects, and leaves servers without accounts as they were", async () => {
  await trustFolderAsPerson('claude', join(at.root, 'projects'), env)
  expect(await trustFolderAsPerson('claude', project(), {})).toBe(false)
  at.accounts = false
  expect(await trustFolderAsPerson('claude', project(), env)).toBe(false)
  expect(at.ran).toEqual([])
})
