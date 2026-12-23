import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, beforeEach, expect, it, vi } from 'vitest'
import { runAutomationPrecheck } from '../../automations/dispatch/precheck-runner'
import { execFileCapture } from '../../git/command-runner/process-capture/exec-file-capture'
import { runHook } from '../../workspace-hooks/hooks'

const base = realpathSync(mkdtempSync(join(tmpdir(), 'orca-programs-in-projects-')))
const project = join(base, 'alpha')
/** Stands in for orca-as: says who it was asked to be, and starts nothing. */
const helper = join(base, 'helper')
const platform = process.platform

beforeEach(() => {
  mkdirSync(join(base, 'orca-team'), { recursive: true })
  mkdirSync(project, { recursive: true })
  writeFileSync(helper, '#!/bin/sh\necho "as $1"\n', { mode: 0o755 })
  const folders = [{ path: project, account: 30_001, env: {}, replacedEnv: {} }]
  writeFileSync(
    join(base, 'orca-team', 'folder-accounts.json'),
    JSON.stringify({ helper, folders })
  )
  vi.stubEnv('ORCA_TEAM_ACCOUNTS', '1')
  vi.stubEnv('ORCA_USER_DATA_PATH', base)
  vi.stubEnv('ORCA_CHILD_PROCESS_WORKER_DISABLED', '1')
  Object.defineProperty(process, 'platform', { value: 'linux' })
})
afterEach(() => {
  Object.defineProperty(process, 'platform', { value: platform })
  vi.unstubAllEnvs()
})
afterAll(() => rmSync(base, { recursive: true, force: true }))

it.skipIf(platform === 'win32')(
  "starts Git without the worker, a project's archive script and a precheck under the project's account",
  async () => {
    const git = await execFileCapture('git', ['status'], { cwd: project, encoding: 'utf8' })
    expect(git.stdout).toBe('as 30001\n')
    const hooks = { scripts: { archive: 'id -u' } }
    const repo = { id: 'alpha', path: project, displayName: 'alpha', badgeColor: '', addedAt: 0 }
    const archived = await runHook('archive', project, repo, undefined, undefined, { hooks })
    expect(archived).toMatchObject({ success: true, output: expect.stringContaining('as 30001') })
    const precheck = { command: 'id -u', timeoutSeconds: 10 }
    const checked = await runAutomationPrecheck({
      precheck,
      target: { type: 'local', cwd: project }
    })
    expect(checked).toMatchObject({ exitCode: 0, stdout: 'as 30001\n' })
  }
)

it.skipIf(platform === 'win32')(
  "never runs a precheck in a bot's home or an archive script on a shelf as the server",
  async () => {
    const refused = "This command can't run here: the folder belongs to no project."
    const home = join(base, 'bots', 'helper')
    const shelf = join(base, 'workspaces')
    mkdirSync(home, { recursive: true })
    mkdirSync(shelf)
    chmodSync(shelf, 0o1771)
    const precheck = { command: 'id -u', timeoutSeconds: 10 }
    const checked = await runAutomationPrecheck({ precheck, target: { type: 'local', cwd: home } })
    expect(checked).toMatchObject({ exitCode: null, stdout: '', error: refused })
    const hooks = { scripts: { archive: 'id -u' } }
    const repo = { id: 'alpha', path: project, displayName: 'alpha', badgeColor: '', addedAt: 0 }
    const archived = await runHook('archive', shelf, repo, undefined, undefined, { hooks })
    expect(archived).toMatchObject({ success: false, output: expect.stringContaining(refused) })
  }
)
