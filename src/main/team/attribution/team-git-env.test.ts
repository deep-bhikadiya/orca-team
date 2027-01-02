import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type * as FolderAccountsModule from '@orca/process-host/folder-accounts'
import type { FolderAccounts } from '@orca/process-host/folder-accounts'
import { gitExecFileAsync } from '../../git/command-runner/git-exec-file'
import { runWithActiveRpcCaller } from '../../runtime/rpc/callers/active-call'
import type * as AccountLaunch from '../accounts/account-launch'
import { TeamDirectory, setActiveTeamDirectory } from '../authz/team-directory'
import { runningCommand, setGitDoor } from '../github/go-between-config'
import { setTeamSessionEnv } from './team-attribution'
import { withTeamGitEnv } from './team-git-env'

const accounts = vi.hoisted((): { on: boolean; list: { helper: string; folders: object[] } } => ({
  on: true,
  list: { helper: '', folders: [] }
}))
vi.mock('../accounts/account-launch', async (actual) => ({
  ...(await actual<typeof AccountLaunch>()),
  areTeamAccountsEnabled: () => accounts.on
}))
vi.mock('@orca/process-host/folder-accounts', async (actual) => {
  const real = await actual<typeof FolderAccountsModule>()
  return {
    ...real,
    underFolderAccount: (spec: Parameters<typeof real.underFolderAccount>[0]) =>
      real.underFolderAccount(
        spec,
        // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the test's own list.
        accounts.on ? (accounts.list as FolderAccounts) : null
      )
  }
})

let root: string

beforeEach(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), 'team-git-env-')))
  accounts.on = true
  const folder = (name: string, account: number) => ({
    path: join(root, name),
    account,
    env: {},
    replacedEnv: {}
  })
  accounts.list = {
    helper: join(root, 'orca-as'),
    folders: [folder('app', 30_001), folder('unknown', 30_002)]
  }
  await writeFile(accounts.list.helper, '#!/bin/sh\nshift 2\nexec "$@"\n', { mode: 0o755 })
  for (const name of ['app', 'unknown', 'outside']) {
    await mkdir(join(root, name))
  }
  const directory = new TeamDirectory()
  directory.replace(
    [
      {
        id: 'mia',
        email: 'mia@example.com',
        displayName: 'Mia',
        gitName: null,
        gitEmail: null,
        role: 'member',
        status: 'active',
        hasPassword: true,
        createdAt: 0,
        updatedAt: 0,
        lastSignInAt: null
      }
    ],
    [
      {
        deviceId: 'laptop',
        userId: 'mia',
        label: null,
        linkedAt: 0,
        linkedBy: null,
        revokedAt: null
      }
    ]
  )
  directory.noteDeviceIds(['laptop', 'laptop', undefined])
  setActiveTeamDirectory(directory)
  setTeamSessionEnv(() => ({ GH_TOKEN: 'token-of-mia' }))
  setGitDoor({
    port: 1,
    projectOf: (account) => (account === 30_001 ? 'app' : undefined),
    addressStarts: () => [],
    root,
    letRead: async () => {},
    user: () => undefined,
    writerOf: () => null
  })
})
afterEach(async () => {
  setGitDoor(null)
  setTeamSessionEnv(null)
  setActiveTeamDirectory(null)
  await rm(root, { recursive: true, force: true })
})

/** What a program that Git starts gets to see. */
async function seenIn(folder: string): Promise<string> {
  const { stdout } = await runWithActiveRpcCaller(
    { kind: 'paired-device', deviceId: 'laptop' },
    () => gitExecFileAsync(['-c', 'alias.seen=!env', 'seen'], { cwd: join(root, folder) })
  )
  return stdout
}

it("gives Git in a project an id that ends with the command, not the person's token", async () => {
  const seen = await seenIn('app')
  const id = /http:\/\/(once-[\w-]+):x@127/.exec(seen)?.[1]
  expect(id).toBeDefined()
  expect(runningCommand(id ?? '')).toBeUndefined()
  expect(seen).toContain('GIT_AUTHOR_NAME=Mia')
  expect(seen).not.toContain('token-of-mia')
})

it('asks no GitHub for a project the server does not know yet, and says why', async () => {
  const fetch = runWithActiveRpcCaller({ kind: 'paired-device', deviceId: 'laptop' }, () =>
    gitExecFileAsync(['fetch', 'https://github.com/example/app'], { cwd: join(root, 'unknown') })
  )
  await expect(fetch).rejects.toThrow('The server is still starting. Try again in a moment.')
  const seen = await seenIn('unknown')
  expect(seen).toContain('GIT_AUTHOR_NAME=Mia')
  expect(seen).not.toMatch(/once-|token-of-mia/)
})

it('lets only a push push', async () => {
  const mayPush = (...args: string[]): boolean | undefined =>
    runWithActiveRpcCaller({ kind: 'paired-device', deviceId: 'laptop' }, () => {
      const { options, endTeamGit } = withTeamGitEnv(args, { cwd: join(root, 'app') })
      const id = /(once-[\w-]+):x@/.exec(JSON.stringify(options))?.[1] ?? ''
      const command = runningCommand(id)
      endTeamGit()
      return command?.mayPush
    })
  expect(mayPush('-c', 'a.b=push', 'push', 'origin')).toBe(true)
  expect(mayPush('commit', '-m', 'push')).toBe(false)
})

it("counts Git in a chat without a project as that chat's, whose repositories are linked to it alone", () => {
  const chat = '11111111-1111-4111-8111-111111111111'
  const path = `/home/orca/orca/no-project/mia/threads/${chat}`
  accounts.list.folders.push({
    path: '/home/orca/orca/no-project/mia',
    account: 30_003,
    env: {},
    replacedEnv: {}
  })
  runWithActiveRpcCaller({ kind: 'paired-device', deviceId: 'laptop' }, () => {
    const { options, endTeamGit } = withTeamGitEnv(['push'], { cwd: path })
    const id = /(once-[\w-]+):x@/.exec(JSON.stringify(options))?.[1] ?? ''
    expect(runningCommand(id)).toMatchObject({ project: `folder:${chat}`, mayPush: true })
    endTeamGit()
  })
})

it('leaves Git elsewhere, and without separate accounts, as it was', async () => {
  expect(await seenIn('outside')).toContain('GH_TOKEN=token-of-mia')
  accounts.on = false
  expect(await seenIn('app')).toContain('GH_TOKEN=token-of-mia')
})
