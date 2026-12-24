import { execFileSync, spawnSync } from 'node:child_process'
import {
  chmodSync,
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

const SYNC_BRANCH = 'orca-team/upstream-sync'
let folder
let env

const git = (repository, ...args) =>
  execFileSync('git', args, {
    cwd: join(folder, repository),
    env,
    encoding: 'utf8',
    stdio: 'pipe'
  }).trim()

function commit(repository, files) {
  for (const [path, text] of Object.entries(files)) {
    const file = join(folder, repository, path)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, `${text}\n`)
  }
  git(repository, 'add', '-A')
  git(repository, 'commit', '-q', '-m', 'change')
}

/** Runs the real script in the fork's checkout, with local folders in place of GitHub. */
function sync(...args) {
  const { status, stdout, stderr } = spawnSync(
    'bash',
    ['config/scripts/orca-team/sync-upstream.sh', ...args],
    { cwd: join(folder, 'fork'), env, encoding: 'utf8' }
  )
  return { status, output: stdout + stderr }
}

/** What the fork's own server holds on a branch. */
const pushed = (branch, path) => git('origin', 'show', `${branch}:${path}`)

// The script is a Bash program for a Mac or Linux.
describe.skipIf(process.platform === 'win32')('the weekly sync from upstream', () => {
  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), 'orca-team-sync-'))
    const bin = join(folder, 'bin')
    mkdirSync(bin)
    // Stands in for the GitHub command: it notes what it was asked, and knows no open pull request.
    writeFileSync(
      join(bin, 'gh'),
      `#!/bin/sh\necho "$*" >> '${folder}/github'\n[ "$1 $2" != 'pr view' ]\n`
    )
    chmodSync(join(bin, 'gh'), 0o755)
    writeFileSync(join(folder, 'github'), '')
    env = {
      PATH: `${bin}:${process.env.PATH}`,
      HOME: folder,
      GIT_CONFIG_NOSYSTEM: '1',
      GIT_AUTHOR_NAME: 'Olivia',
      GIT_AUTHOR_EMAIL: 'olivia@example.com',
      GIT_COMMITTER_NAME: 'Olivia',
      GIT_COMMITTER_EMAIL: 'olivia@example.com',
      UPSTREAM_URL: join(folder, 'upstream'),
      FORK_REPO: 'example/orca-team'
    }
    execFileSync('git', ['init', '-q', '-b', 'main', join(folder, 'upstream')], { env })
    commit('upstream', { 'src/start.ts': 'start()' })
    execFileSync('git', ['clone', '-q', '--bare', 'upstream', 'origin'], { cwd: folder, env })
    execFileSync('git', ['clone', '-q', 'origin', 'fork'], { cwd: folder, env })
    cpSync(import.meta.dirname, join(folder, 'fork/config/scripts/orca-team'), { recursive: true })
    commit('fork', { 'src/start.ts': 'start(teamMode)', 'src/team/roles.ts': 'owner, member' })
    git('fork', 'push', '-q', 'origin', 'main')
  })
  afterEach(() => rmSync(folder, { recursive: true, force: true }))

  it('brings in what is new, keeps what is ours, and never touches main', () => {
    const main = git('origin', 'rev-parse', 'main')
    commit('upstream', { 'src/search.ts': 'search()' })

    expect(sync('--no-pr')).toMatchObject({ status: 0 })
    expect(pushed(SYNC_BRANCH, 'src/search.ts')).toBe('search()')
    expect(pushed(SYNC_BRANCH, 'src/start.ts')).toBe('start(teamMode)')
    expect(pushed(SYNC_BRANCH, 'src/team/roles.ts')).toBe('owner, member')
    // A real merge: the next sync then brings only what is newer.
    expect(git('origin', 'rev-parse', `${SYNC_BRANCH}^1`, `${SYNC_BRANCH}^2`).split('\n')).toEqual([
      main,
      git('upstream', 'rev-parse', 'main')
    ])
    expect(git('origin', 'rev-parse', 'main')).toBe(main)
    expect(readFileSync(join(folder, 'github'), 'utf8')).toBe('')
  })

  it('stops at a conflict, and goes on only when a person has resolved it', () => {
    commit('upstream', { 'src/start.ts': 'start(fast)' })

    const stopped = sync('--no-pr')
    expect(stopped.status).toBe(1)
    expect(stopped.output).toContain('  src/start.ts\n')
    expect(sync('--continue', '--no-pr').status).toBe(1)
    expect(git('origin', 'branch', '--list', SYNC_BRANCH)).toBe('')

    writeFileSync(join(folder, 'fork/src/start.ts'), 'start(fast, teamMode)\n')
    git('fork', 'add', 'src/start.ts')
    expect(sync('--continue', '--no-pr').status).toBe(0)
    expect(pushed(SYNC_BRANCH, 'src/start.ts')).toBe('start(fast, teamMode)')
    expect(pushed(SYNC_BRANCH, 'src/team/roles.ts')).toBe('owner, member')
  })

  it("asks for a pull request in the fork, and copies upstream's newest finished release", () => {
    commit('upstream', { 'src/search.ts': 'search()' })
    for (const release of ['v1.9.0', 'v1.10.0', 'v1.11.0-rc.1']) {
      git('upstream', 'tag', release)
    }

    expect(sync().status).toBe(0)
    const asked = readFileSync(join(folder, 'github'), 'utf8')
    expect(asked).toContain(
      'pr create -R example/orca-team --base main --head orca-team/upstream-sync'
    )
    expect(asked.match(/refs\/tags\/\S+/g)).toEqual(['refs/tags/v1.10.0'])
    expect(asked).not.toMatch(/-R stablyai|repos\/stablyai/)
  })
})
