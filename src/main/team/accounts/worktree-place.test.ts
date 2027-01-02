// With separate accounts, Git runs under the project's account, which can't write beside the project. So
// the server has to ready the place of a new worktree first, whichever way upstream makes one.
import { execFileSync } from 'node:child_process'
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { addWorktree } from '../../git/worktrees/creation/worktree-add'
import { addLockedWorktreePreparation } from '../../git/worktrees/creation/worktree-preparation-add'
import { addSparseWorktree } from '../../git/worktrees/creation/worktree-sparse-add'
import { moveWorktree } from '../../git/worktrees/movement/worktree-move'
import { runTaskFolderGit } from '../../runtime/workspaces/task-folder/task-folder-git'
import type * as AccountLaunch from './account-launch'
import type * as AccountCommands from './account-commands'
import { openToAccount } from './worktree-place'

const places = vi.hoisted(() => ({
  roots: new Array<string>(),
  shelves: new Array<string>(),
  closed: new Array<string>()
}))
vi.mock('./account-launch', async (original) => ({
  ...(await original<typeof AccountLaunch>()),
  PROJECT_ROOTS: places.roots,
  PROJECT_SHELVES: places.shelves,
  CLOSED_SHELVES: places.closed
}))
// Changing accounts and rights needs a real server. This notes who would do what, and makes the folder.
vi.mock('./account-commands', async (original) => ({
  ...(await original<typeof AccountCommands>()),
  runAccountCommand: async (program: string, args: string[]) => {
    const isServer = basename(program) === 'setfacl'
    const [account, command] = isServer ? ['server', program] : [args[0], args[2]]
    const target = args.at(-1) ?? ''
    if (basename(command) === 'mkdir') {
      mkdirSync(target, { mode: 0o700 })
    }
    note(`${account} ${basename(command)} ${target}`)
    return ''
  }
}))

const platform = process.platform
let base: string
let shop: string
let shelf: string

/** One list for the server's own steps and for what the project's account runs, in their order. */
const note = (line: string): void => appendFileSync(join(base, 'log'), `${line}\n`)
/** The steps that touch a place, each as who, what and where. */
const steps = (): string[] =>
  readFileSync(join(base, 'log'), 'utf8')
    .trim()
    .split('\n')
    .flatMap((line) => {
      const git = /^(\S+) \S*git .*\bworktree (add|move)\b/.exec(line)
      return git ? [`${git[1]} git worktree ${git[2]}`] : / \S*git /.test(line) ? [] : [line]
    })
const git = (...args: string[]) => execFileSync('git', args, { cwd: shop, stdio: 'ignore' })

beforeEach(() => {
  base = realpathSync(mkdtempSync(join(tmpdir(), 'orca-worktree-place-')))
  shop = join(base, 'projects', 'shop')
  shelf = join(base, 'workspaces')
  places.roots.splice(0, 1, base)
  places.shelves.splice(0, 1, shelf)
  places.closed.splice(0, 1, join(base, 'no-project'))
  mkdirSync(join(shop, 'src'), { recursive: true })
  writeFileSync(join(shop, 'src', 'index.ts'), 'export {}\n')
  git('init', '-q', '-b', 'main')
  git('add', '-A')
  git('-c', 'user.name=Mia', '-c', 'user.email=mia@example.com', 'commit', '-qm', 'first')

  mkdirSync(join(base, 'orca-team'))
  // Stands in for orca-as: notes the account and the command, then runs it.
  const helper = join(base, 'helper')
  const runs = `#!/bin/sh\nwho=$1\nshift 2\necho "$who $*" >>'${join(base, 'log')}'\nexec "$@"\n`
  writeFileSync(helper, runs, { mode: 0o755 })
  const folders = [{ path: shop, account: 30_001, env: {}, replacedEnv: {} }]
  writeFileSync(
    join(base, 'orca-team', 'folder-accounts.json'),
    JSON.stringify({ helper, folders })
  )
  vi.stubEnv('ORCA_TEAM_ACCOUNTS', '1')
  vi.stubEnv('ORCA_USER_DATA_PATH', base)
  Object.defineProperty(process, 'platform', { value: 'linux' })
})
afterEach(() => {
  Object.defineProperty(process, 'platform', { value: platform })
  vi.unstubAllEnvs()
  rmSync(base, { recursive: true, force: true })
})

const WAYS: [string, (target: string) => Promise<unknown>][] = [
  ['a workspace', (target) => addWorktree(shop, target, 'feature', 'HEAD')],
  [
    'a workspace with only some folders',
    (target) => addSparseWorktree(shop, target, 'feature', ['src'], 'HEAD')
  ],
  [
    'a workspace kept ready for later',
    (target) => addLockedWorktreePreparation(shop, target, 'HEAD', 'kept ready', {})
  ],
  [
    'a project in a task folder',
    (target) => runTaskFolderGit(shop, ['worktree', 'add', '-b', 'feature', '--', target, 'HEAD'])
  ]
]

it.skipIf(platform === 'win32').each(WAYS)(
  "readies the place for %s before Git makes it under the project's account",
  async (_what, make) => {
    const target = join(shelf, 'feature')
    await make(target)
    expect(steps()).toEqual([
      `server setfacl ${shelf}`,
      `30001 mkdir ${target}`,
      `30001 setfacl ${target}`,
      '30001 git worktree add'
    ])
    expect(existsSync(join(target, '.git'))).toBe(true)
  }
)

it.skipIf(platform === 'win32')(
  'readies only the folder around a workspace that moves',
  async () => {
    const [from, to] = [join(shelf, 'feature'), join(shelf, 'renamed', 'feature')]
    git('worktree', 'add', '-q', from)
    await moveWorktree(shop, from, to)
    expect(steps()).toEqual([`server setfacl ${join(shelf, 'renamed')}`, '30001 git worktree move'])
    expect(existsSync(join(to, '.git'))).toBe(true)
  }
)

it.skipIf(platform === 'win32')(
  "gives no account a say in the folder that everyone's bots are in",
  async () => {
    places.closed.push(shelf)
    expect(await openToAccount(shelf, 30_001)).toBe(false)
    expect(await openToAccount(join(shelf, 'new'), 30_001)).toBe(false)
    places.closed.pop()
    expect([existsSync(join(base, 'log')), existsSync(join(shelf, 'new'))]).toEqual([false, false])
  }
)

it.skipIf(platform === 'win32')(
  "opens no place among people's chats without a project, also not through a link",
  async () => {
    mkdirSync(join(base, 'no-project'))
    mkdirSync(shelf)
    symlinkSync(join(base, 'no-project'), join(shelf, 'link'))
    for (const place of [join(base, 'no-project', 'ben'), join(shelf, 'link', 'ben')]) {
      expect(await openToAccount(place, 30_001)).toBe(false)
    }
    expect(existsSync(join(base, 'no-project', 'ben'))).toBe(false)
  }
)
