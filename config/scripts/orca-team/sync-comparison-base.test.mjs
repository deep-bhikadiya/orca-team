import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { resolveComparisonBase, resolveMainBase } from '../git/pr-diff-base/changed-sources.mjs'
import { historyBehind } from './sync-comparison-base.mjs'

// What these protect: the checks that compare a change with its base must see all of our own work in a sync,
// and may only leave out commits that are in upstream's main.

const rules = (admit, refuse) => [
  'export function admit(method) {',
  ...admit,
  '}',
  'export function refuse(method) {',
  ...refuse,
  '}'
]
const ADMIT = rules(['  return check(method)'], ['  return drop(method)'])
const HOOKED = rules(
  ['  denyTeamCall(method)', '  return check(method)'],
  ['  countRefusal(method)', '  return drop(method)']
)
const NEWER = rules(['  return checkAll(method)'], ['  return dropAll(method)'])
const FITTED = rules(
  ['  denyTeamCall(method)', '  noteTeamCall(method)', '  return checkAll(method)'],
  ['  countRefusal(method, newReason)', '  return dropAll(method)']
)

let folder
let work
let warnings

const gitIn = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: 'pipe' })
const git = (...args) => gitIn(work, ...args).trim()

function write(files) {
  for (const [path, lines] of Object.entries(files)) {
    const file = join(work, path)
    rmSync(file, { force: true })
    if (lines) {
      mkdirSync(dirname(file), { recursive: true })
      writeFileSync(file, `${lines.join('\n')}\n`)
    }
  }
}

/** Commits `files` on `branch`; with `mergeOf` it is a merge that holds exactly what is written here. */
function commit(branch, files, mergeOf) {
  git('switch', '-q', branch)
  if (mergeOf) {
    git('merge', '-q', '--no-commit', '--no-ff', '-s', 'ours', mergeOf)
  }
  write(files)
  git('add', '-A')
  git('commit', '-q', '--allow-empty', '-m', 'change')
}

/** GitHub's checkout of a pull request: a shallow clone at a merge of `branch` with main. */
function checkOutPullRequest(branch, depth = 50) {
  git('push', '-q', '--force', 'origin', 'main', branch)
  git('push', '-q', '--force', 'upstream', 'upstream:main')
  git('switch', '-q', '--detach', 'main')
  git('merge', '-q', '--no-ff', '-m', 'merge ref', branch)
  git('push', '-q', '--force', 'origin', 'HEAD:refs/pull/1/merge')
  const checkout = mkdtempSync(join(folder, 'checkout-'))
  gitIn(checkout, 'init', '-q')
  gitIn(checkout, 'remote', 'add', 'origin', pathToFileURL(join(folder, 'origin')).href)
  gitIn(checkout, 'fetch', '-q', `--depth=${depth}`, 'origin', 'refs/pull/1/merge')
  gitIn(checkout, 'checkout', '-q', 'FETCH_HEAD')
  return checkout
}

/** The lines that a check would count as added (or as removed) by this pull request, as `path: line`. */
function countedAsOurs(checkout, sign = '+') {
  const base = resolveComparisonBase(checkout)
  let file
  const lines = []
  for (const row of gitIn(checkout, 'diff', '--no-renames', '-U0', base, 'HEAD').split('\n')) {
    if (row.startsWith('diff ')) {
      file = row.split(' b/')[1]
    } else if (row.startsWith(sign) && !/^(\+\+\+|---) /.test(row)) {
      lines.push(`${file}: ${row.slice(1).trim()}`)
    }
  }
  return lines
}

/** Upstream changes a line that we have a hook next to, and adds a file. */
function upstreamMovesOn() {
  commit('upstream', { 'src/admit.js': NEWER, 'src/new.js': ['upstream wrote this'] })
}

describe('sync-comparison-base', () => {
  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), 'orca-team-sync-base-'))
    work = join(folder, 'work')
    const config = join(folder, 'gitconfig')
    writeFileSync(
      config,
      [
        '[user]\nname = Test\nemail = test@example.com',
        '[commit]\ngpgsign = false',
        // GitHub also hands out single commits and folders.
        '[uploadpack]\nallowFilter = true\nallowAnySHA1InWant = true',
        `[url "${pathToFileURL(join(folder, 'upstream')).href}"]`,
        'insteadOf = https://github.com/stablyai/orca.git'
      ].join('\n')
    )
    vi.stubEnv('GIT_CONFIG_GLOBAL', config)
    vi.stubEnv('GITHUB_EVENT_NAME', 'pull_request')
    vi.stubEnv('CI', 'true')
    warnings = vi.spyOn(console, 'error').mockImplementation(() => {})
    for (const name of ['origin', 'upstream']) {
      execFileSync('git', ['init', '-q', '--bare', '-b', 'main', join(folder, name)])
    }
    execFileSync('git', ['init', '-q', '-b', 'upstream', work])
    git('remote', 'add', 'origin', join(folder, 'origin'))
    git('remote', 'add', 'upstream', join(folder, 'upstream'))
    git('commit', '-q', '--allow-empty', '-m', 'start')
    commit('upstream', { 'src/admit.js': ADMIT, 'src/old.js': ['one', 'two', 'three', 'four'] })
    git('switch', '-q', '-c', 'main')
    commit('main', { 'src/admit.js': HOOKED, 'src/team/gate.js': ['our gate'] })
  })

  afterEach(() => {
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
    rmSync(folder, { recursive: true, force: true, maxRetries: 10 })
  })

  it('counts only what we wrote in a sync, also where it clashed', () => {
    upstreamMovesOn()
    git('switch', '-q', '-c', 'sync', 'main')
    commit('sync', { 'src/admit.js': FITTED, 'src/new.js': ['upstream wrote this'] }, 'upstream')
    commit('sync', { 'src/team/gate.js': ['our gate', 'fitted to the new upstream'] })

    const checkout = checkOutPullRequest('sync')
    expect(countedAsOurs(checkout)).toEqual([
      'src/admit.js: noteTeamCall(method)',
      'src/admit.js: countRefusal(method, newReason)',
      'src/team/gate.js: fitted to the new upstream'
    ])
    expect(historyBehind(resolveComparisonBase(checkout))).toEqual([
      git('rev-parse', 'upstream'),
      git('rev-parse', 'main')
    ])
  })

  it('counts what a sync removes, also next to a clash', () => {
    upstreamMovesOn()
    git('switch', '-q', '-c', 'sync', 'main')
    const files = { 'src/new.js': ['upstream wrote this', 'slipped in'], 'src/old.js': ['one'] }
    const [start, , ...rest] = FITTED
    commit('sync', { 'src/admit.js': [start, ...rest.slice(0, 3)], ...files }, 'upstream')

    const checkout = checkOutPullRequest('sync')
    expect(countedAsOurs(checkout)).toContain('src/new.js: slipped in')
    expect(countedAsOurs(checkout, '-')).toEqual([
      'src/admit.js: denyTeamCall(method)',
      'src/admit.js: }',
      'src/admit.js: export function refuse(method) {',
      'src/admit.js: countRefusal(method)',
      'src/old.js: two',
      'src/old.js: three',
      'src/old.js: four'
    ])
  })

  it('gives no room for something of ours when upstream lines or files are gone', () => {
    const imports = (...names) => names.map((name) => `import './${name}'`)
    commit('upstream', { 'src/imports.js': imports('a', 'b', 'c') })
    git('switch', '-q', 'main')
    git('merge', '-q', '--no-ff', '-m', 'sync', 'upstream')
    commit('main', {
      'src/imports.js': imports('a', 'gate', 'c'),
      'src/old.js': ['one', 'our hook', 'three', 'four']
    })
    commit('upstream', {
      'src/imports.js': imports('a', 'b2', 'c'),
      'src/old.js': null,
      'src/left-out.js': ['only upstream had this']
    })
    git('switch', '-q', '-c', 'sync', 'main')
    const files = { 'src/imports.js': imports('a', 'gate', 'gate2', 'c'), 'src/old.js': null }
    commit('sync', files, 'upstream')

    const checkout = checkOutPullRequest('sync')
    expect(countedAsOurs(checkout, '-')).toEqual([])
    expect(countedAsOurs(checkout)).toEqual(["src/imports.js: import './gate2'"])
  })

  it('never compares with half of a change, which a check could not read', () => {
    const list = (...start) => [...start, '  one: 1', '}']
    commit('upstream', { 'src/list.js': list('export const list = {') })
    git('switch', '-q', 'main')
    git('merge', '-q', '--no-ff', '-m', 'sync', 'upstream')
    commit('main', { 'src/list.js': list('export const list = {', '  gate: 0,') })
    const newer = list('export const lists = {')
    commit('upstream', { 'src/list.js': newer })
    git('switch', '-q', '-c', 'sync', 'main')
    // Without this new first line, the rest is no code any more.
    commit('sync', { 'src/list.js': list('export const all = {', '  gate: 0,') }, 'upstream')

    const checkout = checkOutPullRequest('sync')
    const base = resolveComparisonBase(checkout)
    expect(gitIn(checkout, 'show', `${base}:src/list.js`)).toBe(`${newer.join('\n')}\n`)
  })

  it('takes a sync out of a catalog and leaves the old keys of both sides', () => {
    const catalog = (...names) =>
      JSON.stringify(
        Object.fromEntries(names.map((name) => [name, { [`${name}Key`]: 1 }])),
        null,
        2
      ).split('\n')
    commit('upstream', { 'src/en.json': catalog('a', 'z') })
    git('switch', '-q', 'main')
    git('merge', '-q', '--no-ff', '-m', 'sync', 'upstream')
    commit('main', { 'src/en.json': catalog('a', 'z', 'gate') })
    commit('upstream', { 'src/en.json': catalog('a', 'z', 'newer') })
    git('switch', '-q', '-c', 'sync', 'main')
    commit('sync', { 'src/en.json': catalog('a', 'added', 'z', 'gate', 'newer') }, 'upstream')

    const checkout = checkOutPullRequest('sync')
    expect(gitIn(checkout, 'show', `${resolveComparisonBase(checkout)}:src/en.json`)).toBe(
      `${catalog('a', 'z', 'gate', 'newer').join('\n')}\n`
    )
  })

  it('never compares with a merge of git that the sync had to correct', () => {
    const lines = ['const one = 1', 'const two = 2', 'const three = 3', 'const four = 4']
    commit('upstream', { 'src/twice.js': lines })
    git('switch', '-q', 'main')
    git('merge', '-q', '--no-ff', '-m', 'sync', 'upstream')
    commit('main', { 'src/twice.js': ['const zero = 0', ...lines] })
    commit('upstream', { 'src/twice.js': [...lines, 'const zero = 0'] })
    git('switch', '-q', '-c', 'sync', 'main')
    commit('sync', { 'src/twice.js': [...lines, 'const zero = 0'] }, 'upstream')

    const checkout = checkOutPullRequest('sync')
    expect(gitIn(checkout, 'diff', '--stat', resolveComparisonBase(checkout), 'HEAD')).toBe('')
  })

  it('knows a sync that started from upstream and merged our main', () => {
    commit('upstream', { 'src/earlier.js': ['synced before'] })
    git('switch', '-q', 'main')
    git('merge', '-q', '--no-ff', '-m', 'sync', 'upstream')
    upstreamMovesOn()
    git('switch', '-q', '-c', 'sync', 'upstream')
    commit('sync', { 'src/admit.js': FITTED, 'src/team/gate.js': ['our gate'] }, 'main')

    expect(countedAsOurs(checkOutPullRequest('sync'))).toEqual([
      'src/admit.js: noteTeamCall(method)',
      'src/admit.js: countRefusal(method, newReason)'
    ])
  })

  it('leaves the repository alone when it runs from a git hook', () => {
    upstreamMovesOn()
    git('switch', '-q', '-c', 'sync', 'main')
    commit('sync', { 'src/admit.js': NEWER, 'src/new.js': ['upstream wrote this'] }, 'upstream')
    const checkout = checkOutPullRequest('sync')
    const config = gitIn(checkout, 'config', '--local', '--list')
    vi.stubEnv('GIT_DIR', join(checkout, '.git'))

    expect(countedAsOurs(checkout)).toEqual([])
    expect(gitIn(checkout, 'config', '--local', '--list')).toBe(config)
  })

  it('finds the last synced commit when the checkout has only the newest commits', () => {
    for (let index = 0; index < 6; index += 1) {
      commit('upstream', { 'src/new.js': [`version ${index}`] })
      commit('main', { 'src/team/gate.js': [`gate ${index}`] })
    }
    git('switch', '-q', '-c', 'sync', 'main')
    git('merge', '-q', '--no-ff', '-m', 'sync', 'upstream')
    for (let index = 0; index < 4; index += 1) {
      commit('sync', { 'src/team/fit.js': [`fit ${index}`] })
    }

    expect(countedAsOurs(checkOutPullRequest('sync', 3))).toEqual(['src/team/fit.js: fit 3'])
  })

  it('counts everything in an ordinary change, without asking upstream', () => {
    git('switch', '-q', '-c', 'feature', 'main')
    commit('feature', { 'src/feature.js': ['ours'] })
    commit('main', { 'src/other.js': ['a colleague'] })
    git('switch', '-q', 'feature')
    git('merge', '-q', '--no-ff', '-m', 'catch up', 'main')

    const checkout = checkOutPullRequest('feature')
    rmSync(join(folder, 'upstream'), { recursive: true })

    expect(countedAsOurs(checkout)).toEqual(['src/feature.js: ours'])
    expect(resolveComparisonBase(checkout)).toBe(git('rev-parse', 'main'))
    expect(warnings).not.toHaveBeenCalled()
  })

  it('counts commits as ours that are not in the main of upstream', () => {
    git('switch', '-q', '-c', 'somewhere-else', 'upstream')
    commit('somewhere-else', { 'src/new.js': ['not in upstream'] })
    git('switch', '-q', '-c', 'feature', 'main')
    git('merge', '-q', '--no-ff', '-m', 'merge', 'somewhere-else')

    expect(countedAsOurs(checkOutPullRequest('feature'))).toEqual(['src/new.js: not in upstream'])

    upstreamMovesOn()
    git('switch', '-q', '-c', 'sync', 'feature')
    commit('sync', { 'src/admit.js': NEWER }, 'upstream')

    expect(countedAsOurs(checkOutPullRequest('sync'))).toEqual(['src/new.js: not in upstream'])
  })

  it('fails on CI when upstream cannot be reached, and goes on with a warning elsewhere', () => {
    upstreamMovesOn()
    git('switch', '-q', '-c', 'sync', 'main')
    commit('sync', { 'src/admit.js': NEWER, 'src/new.js': ['upstream wrote this'] }, 'upstream')
    const checkout = checkOutPullRequest('sync')
    rmSync(join(folder, 'upstream'), { recursive: true })

    expect(() => resolveComparisonBase(checkout)).toThrow('Run the job again')
    vi.stubEnv('CI', '')
    expect(resolveComparisonBase(checkout)).toBe(resolveMainBase(checkout))
    expect(warnings.mock.calls.join('\n')).toContain('::warning::')
  })
})
