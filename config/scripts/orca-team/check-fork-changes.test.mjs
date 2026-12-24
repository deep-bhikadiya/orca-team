import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { compareForkChanges, gitIn } from './check-fork-changes.mjs'

const GATE = "import { denyTeamCall } from '../team/gate'"
const CALL = '  const denied = denyTeamCall(method)'
const UPSTREAM_FILE = ['export function admit(method) {', '  return check(method)', '}']
const HOOKED_FILE = [GATE, UPSTREAM_FILE[0], CALL, ...UPSTREAM_FILE.slice(1)]
const TEAM_TEST = ["it('refuses a member', () => {})", "it('lets the owner in', () => {})"]

let root
const git = (...args) =>
  execFileSync('git', ['-c', 'commit.gpgsign=false', ...args], { cwd: root, stdio: 'pipe' })

/** Commits `files` on `branch`; null deletes one, and a second parent makes it a merge. */
function commit(branch, files, mergeOf) {
  git('switch', '-q', branch)
  if (mergeOf) {
    // As a person who resolves by hand would: the merge holds exactly what is written below.
    git('merge', '-q', '--no-commit', '--no-ff', '-s', 'ours', mergeOf)
  }
  for (const [path, lines] of Object.entries(files)) {
    const file = join(root, path)
    rmSync(file, { force: true })
    if (lines) {
      mkdirSync(dirname(file), { recursive: true })
      writeFileSync(file, `${lines.join('\n')}\n`)
    }
  }
  git('add', '-A')
  git('commit', '-q', '--allow-empty', '-m', 'change')
}

/** One weekly sync: upstream changes `upstream`, and the merge ends up holding `merged`. */
function sync({ upstream, merged, notes }) {
  commit('upstream', upstream)
  git('switch', '-q', '-c', 'sync', 'main')
  commit('sync', { ...upstream, ...merged }, 'upstream')
  return compareForkChanges({
    git: gitIn(root),
    base: 'main',
    head: 'sync',
    upstream: 'upstream',
    notes
  })
}

const pathsOf = (findings) => findings.map(({ path }) => path)

describe('check-fork-changes', () => {
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'orca-team-fork-changes-'))
    execFileSync('git', ['init', '-q', '-b', 'upstream', root])
    git('config', 'user.name', 'Test')
    git('config', 'user.email', 'test@example.com')
    writeFileSync(join(root, 'README.md'), 'Orca\n')
    git('add', '-A')
    git('commit', '-q', '-m', 'start')
    commit('upstream', {
      'src/admit.js': UPSTREAM_FILE,
      'src/updater.js': ['if (!app.isPackaged) {', '  return', '}']
    })
    git('switch', '-q', '-c', 'main')
    commit('main', {
      'src/admit.js': HOOKED_FILE,
      'src/updater.js': ['if (!canSelfUpdate()) {', '  return', '}'],
      'src/team/gate.js': ['export const denyTeamCall = () => null'],
      'src/team/gate.test.js': TEAM_TEST
    })
  })

  afterEach(() => rmSync(root, { recursive: true, force: true }))

  it('passes when upstream changes the same file and our lines stay', () => {
    const upstream = { 'src/admit.js': [...UPSTREAM_FILE, 'export const limit = 10'] }
    const merged = { 'src/admit.js': [...HOOKED_FILE, 'export const limit = 10'] }
    const result = sync({ upstream, merged })
    expect(result.newUpstream).not.toBe(result.oldUpstream)
    expect(result).toMatchObject({ refused: [], unexplained: [], explained: [] })
  })

  it('has nothing to compare without new upstream commits', () => {
    git('switch', '-q', '-c', 'feature', 'main')
    commit('feature', { 'src/admit.js': UPSTREAM_FILE, 'src/team/gate.test.js': null })
    const result = compareForkChanges({
      git: gitIn(root),
      base: 'main',
      head: 'feature',
      upstream: 'upstream'
    })
    expect(result).toMatchObject({ refused: [], unexplained: [] })
  })

  it("finds a call that a conflict resolved with upstream's version dropped", () => {
    const upstream = { 'src/admit.js': [...UPSTREAM_FILE, 'export const limit = 10'] }
    const { unexplained } = sync({ upstream, merged: {} })
    expect(unexplained).toEqual([
      {
        path: 'src/admit.js',
        what: 'lost a change of ours',
        lines: [`lost:      ${GATE}`, `lost:      ${CALL.trim()}`],
        reason: undefined
      }
    ])
  })

  it('finds a lost call even when upstream now has the same line somewhere else', () => {
    const elsewhere = [...UPSTREAM_FILE, 'export function other(method) {', CALL, '}']
    const { unexplained } = sync({ upstream: { 'src/admit.js': elsewhere }, merged: {} })
    expect(pathsOf(unexplained)).toEqual(['src/admit.js'])
  })

  it('finds an upstream line that we had replaced and that came back', () => {
    const both = ['if (!app.isPackaged) {', 'if (!canSelfUpdate()) {', '  return', '}']
    const { unexplained } = sync({
      upstream: { 'src/updater.js': ['if (!app.isPackaged) {', '  return', '}', '// new'] },
      merged: { 'src/updater.js': both }
    })
    expect(unexplained).toMatchObject([
      { path: 'src/updater.js', lines: ['came back: if (!app.isPackaged) {'] }
    ])
  })

  it('follows our lines into the file upstream moved the code to', () => {
    const { refused, unexplained } = sync({
      upstream: { 'src/admit.js': null, 'src/calls/admit.js': UPSTREAM_FILE },
      merged: { 'src/calls/admit.js': HOOKED_FILE }
    })
    expect([...refused, ...unexplained]).toEqual([])
  })

  it('says nothing about a line we had replaced when it is in no file that upstream moved or changed', () => {
    const moved = sync({
      upstream: {
        'src/updater.js': null,
        'src/lifecycle/updater.js': ['if (!app.isPackaged) {', '  return', '}']
      },
      merged: { 'src/lifecycle/updater.js': ['if (!canSelfUpdate()) {', '  return', '}'] }
    })
    expect([...moved.refused, ...moved.unexplained]).toEqual([])
  })

  it('finds our replacement lost in a file that upstream moved', () => {
    const { unexplained } = sync({
      upstream: {
        'src/updater.js': null,
        'src/lifecycle/updater.js': ['if (!app.isPackaged) {', '  return', '}']
      },
      merged: {}
    })
    expect(unexplained).toMatchObject([
      { path: 'src/updater.js', lines: ['lost:      if (!canSelfUpdate()) {'] }
    ])
  })

  it('accepts a changed line once the description says why, and still not another file', () => {
    const newCall = '  const denied = denyTeamCall(method, caller)'
    const result = sync({
      upstream: {
        'src/admit.js': [...UPSTREAM_FILE, 'export const limit = 10'],
        'src/updater.js': ['if (!app.isPackaged) {', '  return', '}', '// new']
      },
      merged: { 'src/admit.js': [GATE, UPSTREAM_FILE[0], newCall, ...UPSTREAM_FILE.slice(1)] },
      notes:
        '- `src/admit.js`: upstream passes the caller now, so the team gate takes it too\n- `src/updater.js`: ok'
    })
    expect(pathsOf(result.explained)).toEqual(['src/admit.js'])
    expect(pathsOf(result.unexplained)).toEqual(['src/updater.js'])
  })

  it.each([
    ['a deleted team file', { 'src/team/gate.js': null }, 'src/team/gate.js'],
    ['a deleted team test', { 'src/team/gate.test.js': null }, 'src/team/gate.test.js'],
    ['fewer team tests', { 'src/team/gate.test.js': [TEAM_TEST[0]] }, 'src/team/gate.test.js'],
    [
      'a skipped team test',
      { 'src/team/gate.test.js': [TEAM_TEST[0], TEAM_TEST[1].replace('it(', 'it.skip(')] },
      'src/team/gate.test.js'
    ]
  ])('never accepts %s', (_name, merged, path) => {
    const { refused } = sync({
      upstream: { 'README.md': ['Orca 2'] },
      merged,
      notes: `- \`${path}\`: this does not seem to be needed any more`
    })
    expect(pathsOf(refused)).toEqual([path])
  })
})
