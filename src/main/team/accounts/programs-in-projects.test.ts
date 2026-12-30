import { once } from 'node:events'
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Worker } from 'node:worker_threads'
import {
  runProcess,
  runProcessSync,
  setDefaultProcessLauncher,
  spawnProcess
} from '@orca/process-host'
import { spawnDetachedWithoutInheritance } from '@orca/process-host/isolated-detached-spawn'
import { execNativeFileSync } from '@orca/process-host/native-process-spawn'
import { build } from 'esbuild'
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { runAutomationPrecheck } from '../../automations/dispatch/precheck-runner'
import { gitExecFileAsync } from '../../git/command-runner/git-exec-file'
import { gitExecFileAsyncBuffer } from '../../git/command-runner/git-exec-file-buffer'
import { gitSpawnAfterWindowsEnvironmentReady } from '../../git/command-runner/git-spawn'
import { gitStreamStdout } from '../../git/command-runner/git-stream-stdout'
import { commandExecFileAsync } from '../../git/command-runner/process-capture/command-exec-file'
import { execFileCapture } from '../../git/command-runner/process-capture/exec-file-capture'
import { execFileCaptureToTermination } from '../../git/command-runner/process-capture/exec-file-capture-to-termination'
import { spawnBatchChild } from '../../git/source-control/diffs/git-cat-file-batch-process'
import { listMarkdownDocuments } from '../../filesystem/search/markdown-documents'
import { spawnBundledRipgrep } from '../../ripgrep/bundled-ripgrep-spawn'
import { runBundledRipgrepTextSearch } from '../../ripgrep/bundled-ripgrep-text-search'
import { installMainProcessLaunchers } from '../../startup/main-process-launchers'
import { whenSpawnWorkerReady } from '../../worker-thread-child-process/worker-thread-child-process'
import { runHook } from '../../workspace-hooks/hooks'

const base = realpathSync(mkdtempSync(join(tmpdir(), 'orca-programs-in-projects-')))
const project = join(base, 'alpha')
/** Stands in for orca-as: says who it was asked to be, and starts nothing. */
const helper = join(base, 'helper')
/** A line for each program it was asked to start: the account and the program. */
const started = join(base, 'started')
const platform = process.platform
const workerEntry = join(base, 'worker.cjs')

// The app loads its worker from the build, which tests don't have. A faked platform doesn't reach a worker,
// so this one brings its own.
vi.mock('../../worker-thread-child-process/child-process-worker-factory', () => ({
  createChildProcessWorker: () => new Worker(workerEntry, { env: { ...process.env } })
}))

beforeAll(async () => {
  const folder = join(__dirname, '../../worker-thread-child-process')
  await build({
    entryPoints: [join(folder, 'worker-thread-child-process-entry.ts')],
    outfile: workerEntry,
    bundle: true,
    platform: 'node',
    format: 'cjs',
    // The packages as they are in this checkout, not as they were last built.
    conditions: ['orca-source'],
    banner: { js: "Object.defineProperty(process, 'platform', { value: 'linux' })" },
    logLevel: 'silent'
  })
})
beforeEach(() => {
  mkdirSync(join(base, 'orca-team'), { recursive: true })
  mkdirSync(project, { recursive: true })
  writeFileSync(started, '')
  const says = `#!/bin/sh\necho "as $1"\necho "$1 \${3##*/}" >>'${started}'\n`
  writeFileSync(helper, says, { mode: 0o755 })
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

const inProject = { cwd: project }
const git = { binary: 'git', args: ['cat-file', '--batch'], ...inProject, wsl: null, wslMode: null }
const search = { query: 'x', rootPath: project }

/** Every way the server starts programs in a project. A list by design, so that upstream can't change one
 *  of them unseen; config/scripts/orca-team/program-starts.test.mjs notices new ones. */
const STARTS: [string, string, () => unknown][] = [
  ['runProcess', 'id', () => runProcess({ program: 'id', ...inProject })],
  ['runProcessSync', 'id', () => runProcessSync({ program: 'id', ...inProject })],
  ['spawnProcess', 'id', () => once(spawnProcess({ program: 'id', ...inProject }), 'close')],
  [
    'spawnDetachedWithoutInheritance',
    'id',
    () => once(spawnDetachedWithoutInheritance({ program: 'id', ...inProject }), 'close')
  ],
  ['execNativeFileSync', 'id', () => execNativeFileSync('id', [], inProject)],
  ['a Git command', 'git', () => gitExecFileAsync(['status'], inProject)],
  ['a Git command that returns bytes', 'git', () => gitExecFileAsyncBuffer(['show'], inProject)],
  [
    'a Git command read as it runs',
    'git',
    () => gitStreamStdout(['status'], { ...inProject, onStdout: () => {} })
  ],
  [
    'a Git command left running',
    'git',
    async () => once(await gitSpawnAfterWindowsEnvironmentReady(['status'], inProject), 'close')
  ],
  ['the Git process that reads files', 'git', () => once(spawnBatchChild(git, {}).child, 'close')],
  ['another command-line tool', 'gh', () => commandExecFileAsync('gh', ['--version'], inProject)],
  [
    'a command that must have ended',
    'git',
    () => execFileCaptureToTermination('git', ['gc'], { ...inProject, encoding: 'utf8' })
  ],
  ['a list of files', 'rg', () => once(spawnBundledRipgrep(['--files'], inProject), 'close')],
  ['a list of Markdown files', 'rg', () => listMarkdownDocuments(project)],
  [
    'a text search',
    'rg',
    () =>
      runBundledRipgrepTextSearch({
        options: search,
        rootPath: project,
        resultRootPath: project,
        onSpawn: () => () => {}
      })
  ]
]

it.skipIf(platform === 'win32').each(STARTS)(
  "runs %s in a project under the project's account",
  async (_name, program, start) => {
    // What the helper prints is no answer to some of these; only who ran it counts.
    await Promise.allSettled([(async () => start())()])
    expect(readFileSync(started, 'utf8')).toBe(`30001 ${program}\n`)
  }
)

it.skipIf(platform === 'win32')(
  "runs programs in a project under the project's account from the worker thread too",
  async () => {
    vi.stubEnv('ORCA_CHILD_PROCESS_WORKER_DISABLED', '0')
    installMainProcessLaunchers()
    try {
      expect(await whenSpawnWorkerReady()).toBe(true)
      expect(await runProcess({ program: 'id', ...inProject })).toMatchObject({
        stdout: 'as 30001\n'
      })
      expect(await gitExecFileAsync(['status'], inProject)).toMatchObject({ stdout: 'as 30001\n' })
      let streamed = ''
      const onStdout = (chunk: string): void => void (streamed += chunk)
      await gitStreamStdout(['status'], { ...inProject, onStdout })
      expect(streamed).toBe('as 30001\n')
    } finally {
      setDefaultProcessLauncher(null)
    }
  }
)
