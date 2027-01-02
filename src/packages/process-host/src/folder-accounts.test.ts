import { spawnSync } from 'node:child_process'
import type * as NodeFs from 'node:fs'
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest'
import { underFolderAccount, type FolderAccounts } from './folder-accounts'

/** Who made what: a test can't give its files to another account. */
const makers = vi.hoisted(() => new Map<string, number>())
vi.mock('node:fs', async (importOriginal) => {
  const fs = await importOriginal<typeof NodeFs>()
  const lstatSync = (path: string): unknown => {
    const found = fs.lstatSync(path, { throwIfNoEntry: false })
    return found && Object.assign(found, { uid: makers.get(path) ?? 10_001 })
  }
  return { ...fs, lstatSync }
})
afterEach(() => makers.clear())

const base = realpathSync(mkdtempSync(join(tmpdir(), 'orca-folder-accounts-')))
const project = join(base, 'alpha')
mkdirSync(join(project, 'src'), { recursive: true })
symlinkSync(project, join(base, 'link'))
afterAll(() => rmSync(base, { recursive: true, force: true }))

const helper = '/lib/orca-as'
const accounts: FolderAccounts = {
  helper,
  folders: [
    {
      path: project,
      account: 30_001,
      env: { HOME: '/h' },
      replacedEnv: { CODEX_HOME: '/h/.codex' }
    }
  ]
}
const started = (spec: Parameters<typeof underFolderAccount>[0]) =>
  [underFolderAccount(spec, accounts)].map(({ program, args }) => [program, ...(args ?? [])])[0]

describe('underFolderAccount', () => {
  it('runs a program under the account of the folder it works in, however that is named', () => {
    const under = [helper, '30001', '--', 'git']
    expect(started({ program: 'git', args: ['status'], cwd: project })).toEqual([
      ...under,
      'status'
    ])
    for (const spec of [
      { program: 'git', args: ['-C', join(project, 'src')], cwd: '/' },
      { program: 'git', args: [`--git-dir=${project}/.git`], cwd: '/' },
      { program: 'git', args: ['-C', 'link'], cwd: base },
      { program: 'git', cwd: join(project, 'not-made-yet') }
    ]) {
      expect(started(spec)?.slice(0, 4)).toEqual(under)
    }
    expect(started({ program: 'git', cwd: base })).toEqual(['git'])
    expect(started({ program: 'git', cwd: `${project}-other` })).toEqual(['git'])
  })

  it('goes by the innermost folder, and by the project a link is in when it leads out of all of them', () => {
    const [outer] = accounts.folders
    const inner = { ...outer!, path: join(project, 'src'), account: 30_002 }
    symlinkSync('/', join(project, 'out'))
    for (const folders of [
      [outer!, inner],
      [inner, outer!]
    ]) {
      const account = (cwd: string) =>
        underFolderAccount({ program: 'git', cwd }, { helper, folders }).args?.[0]
      expect(account(join(project, 'src', 'deep'))).toBe('30002')
      expect(account(project)).toBe('30001')
      expect(account(join(project, 'out'))).toBe('30001')
    }
  })

  it('never gives a link in one project the account of the project it leads to', () => {
    const other = join(base, 'beta')
    mkdirSync(other)
    symlinkSync(other, join(project, 'to-beta'))
    const [alpha] = accounts.folders
    const folders = [{ ...alpha!, path: other, account: 30_002 }, alpha!]
    for (const spec of [
      { program: 'git', args: ['status'], cwd: join(project, 'to-beta') },
      { program: 'git', args: ['-C', join(project, 'to-beta'), 'status'], cwd: '/' }
    ]) {
      expect(underFolderAccount(spec, { helper, folders }).args?.[0]).toBe('30001')
    }
  })

  it('leaves alone only what already starts under an account', () => {
    const owner = ['30', 'session', '--']
    expect(started({ program: helper, args: ['20001', '--', 'sh'], cwd: project })?.[0]).toBe(
      helper
    )
    expect(
      started({ program: '/x/orca-provider-exec', args: [...owner, helper, '20001'], cwd: project })
    ).toEqual(['/x/orca-provider-exec', ...owner, helper, '20001'])
    // A file can be named after the helper.
    expect(started({ program: 'git', args: ['add', '--', helper], cwd: project })?.[1]).toBe(
      '30001'
    )
  })

  it("gives the program the account's home and none of the server's settings", () => {
    const env = {
      HOME: '/s',
      CODEX_HOME: '/s/.codex',
      ORCA_TEAM_SECRET: 'x',
      GH_TOKEN: 'x',
      GITHUB_TOKEN: 'x',
      ANTHROPIC_API_KEY: 'x',
      CLAUDE_SECURESTORAGE_CONFIG_DIR: 'x',
      LANG: 'C'
    }
    expect(underFolderAccount({ program: 'git', cwd: project, env }, accounts).env).toEqual({
      HOME: '/h',
      CODEX_HOME: '/h/.codex',
      LANG: 'C'
    })
  })
})

describe('a folder on no list', () => {
  const shelf = join(base, 'shelf')
  const git = (cwd: string, ...args: string[]) =>
    underFolderAccount({ program: 'git', args, cwd, env: {} }, accounts)
  const folder = (...names: string[]): string => {
    const path = join(shelf, ...names)
    mkdirSync(path, { recursive: true })
    return path
  }

  it('runs as the project whose agent made it, before the server knows of it', () => {
    const made = folder('made-by-agent', 'src')
    makers.set(join(shelf, 'made-by-agent'), 30_001)
    expect(git(made, 'status')).toMatchObject({
      program: helper,
      args: ['30001', '--', 'git', 'status'],
      env: { HOME: '/h' }
    })
    // The link could lead to that folder a moment later.
    const link = join(shelf, 'link')
    symlinkSync(folder('of-the-server'), link)
    makers.set(link, 30_001)
    expect(git('/', '-C', link).args?.[0]).toBe('30001')
  })

  it('starts nothing where the maker has no project', () => {
    const made = folder('made-by-person')
    makers.set(made, 20_001)
    expect(() => git(made)).toThrow('account 20001')
  })

  it('runs as the project whose repository a folder of the server leads to', () => {
    const worktree = folder('worktree')
    writeFileSync(join(worktree, '.git'), `gitdir: ${project}/.git/worktrees/x\n`)
    expect(git(worktree).args?.[0]).toBe('30001')
  })

  it('leaves a repository of the server as it is', () => {
    const own = folder('own', 'src')
    mkdirSync(join(shelf, 'own', '.git'))
    const { program, env } = git(own)
    expect([program, env?.GIT_DIR]).toEqual(['git', undefined])
  })

  it('keeps Git out of a repository that others could put in a folder they share', () => {
    const inside = folder('shared', 'new-project')
    const shared = join(shelf, 'shared')
    chmodSync(shared, 0o1771)
    const run = (cwd: string): string =>
      spawnSync('git', ['rev-parse', '--git-dir'], {
        cwd,
        env: { ...process.env, ...git(cwd).env },
        encoding: 'utf8'
      }).stdout.trim()
    spawnSync('git', ['init', '-q', shared])
    expect([run(shared), run(inside)]).toEqual(['', ''])
    spawnSync('git', ['init', '-q', inside])
    expect(run(inside)).toBe('.git')
  })
})
