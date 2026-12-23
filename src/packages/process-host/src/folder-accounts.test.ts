import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { underFolderAccount, type FolderAccounts } from './folder-accounts'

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
    const env = { HOME: '/s', CODEX_HOME: '/s/.codex', ORCA_TEAM_SECRET: 'x', LANG: 'C' }
    expect(underFolderAccount({ program: 'git', cwd: project, env }, accounts).env).toEqual({
      HOME: '/h',
      CODEX_HOME: '/h/.codex',
      LANG: 'C'
    })
  })
})
