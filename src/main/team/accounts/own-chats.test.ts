// Chats without a project, once accounts are separate: whose folder each one gets, and whose account.
import {
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  realpathSync,
  rmSync,
  symlinkSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { folderWorkspaceRepoId } from '#shared/folder-workspaces/folder-workspace-worktree'
import { isThreadWorktree } from '#shared/folder-workspaces/thread-home-worktree'
import type { RuntimeStore } from '../../runtime/construction/runtime-store-contract'
import { createThreadWorkspace } from '../../runtime/repositories/thread-home'
import { runWithActiveRpcCaller } from '../../runtime/rpc/callers/active-call'
import { TeamDirectory, setActiveTeamDirectory } from '../authz/team-directory'
import type { TeamRole, TeamUser } from '../store/team-store-types'
import type * as AccountLaunch from './account-launch'
import { chatAround, chatsByPerson, sharedProject, withOwnChats } from './own-chats'
import { planTeamFolders } from './team-folder-plan'

const place = vi.hoisted(() => ({ shelf: '', bots: '' }))
vi.mock('./account-launch', async (original) => {
  place.shelf = join(realpathSync(mkdtempSync(join(tmpdir(), 'orca-own-chats-'))), 'no-project')
  const real = await original<typeof AccountLaunch>()
  place.bots = join(dirname(place.shelf), 'bots')
  return {
    ...real,
    NO_PROJECT_SHELF: place.shelf,
    BOT_HOMES: place.bots,
    CLOSED_SHELVES: [place.shelf, place.bots]
  }
})

const platform = process.platform
const user = (id: string, role: TeamRole): TeamUser => ({
  id,
  email: `${id}@example.com`,
  displayName: id,
  gitName: null,
  gitEmail: null,
  role,
  status: 'active',
  hasPassword: true,
  createdAt: 0,
  updatedAt: 0,
  lastSignInAt: null
})
const GROUP = 'thread-home-group'
// oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only these reads are reached.
const store = {
  getProjectGroups: () => [
    { id: GROUP, parentPath: null, createdFrom: 'thread-home', executionHostId: 'local' }
  ],
  getFolderWorkspaces: () => [],
  getRepos: () => []
} as unknown as RuntimeStore

let directory: TeamDirectory

beforeEach(() => {
  vi.stubEnv('ORCA_TEAM_ACCOUNTS', '1')
  Object.defineProperty(process, 'platform', { value: 'linux' })
  directory = new TeamDirectory()
  directory.replace([user('olivia', 'owner'), user('mia', 'member'), user('ben', 'member')], [])
  setActiveTeamDirectory(directory)
})
afterEach(() => {
  Object.defineProperty(process, 'platform', { value: platform })
  vi.unstubAllEnvs()
  setActiveTeamDirectory(null)
  rmSync(dirname(place.shelf), { recursive: true, force: true })
})

type Made = { workspaceId: string; folderPath: string }

/** What is made when the person presses Chat in their app. */
async function start(userId: string, create?: () => never): Promise<Made> {
  directory.noteLink(`${userId}-device`, user(userId, directory.user(userId)?.role ?? 'member'))
  const caller = { kind: 'paired-device', deviceId: `${userId}-device` } as const
  let made: Made | undefined
  await runWithActiveRpcCaller(caller, () =>
    createThreadWorkspace(store, async (thread) => {
      made = thread
      create?.()
      // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: nothing here reads the answer.
      return {} as never
    })
  )
  if (!made) {
    throw new Error('nothing was made')
  }
  return made
}

it.skipIf(platform === 'win32')('makes each chat in the folder of whoever starts it', async () => {
  const [one, two, bens] = [await start('mia'), await start('mia'), await start('ben')]
  for (const [{ workspaceId, folderPath }, owner] of [
    [one, 'mia'],
    [two, 'mia'],
    [bens, 'ben']
  ] as const) {
    expect(folderPath).toBe(join(place.shelf, owner, 'threads', workspaceId))
    expect(sharedProject(`folder:${workspaceId}`, folderPath)).toBe(`no-project:${owner}`)
    expect(chatAround(join(folderPath, 'src'))).toBe(`folder:${workspaceId}`)
    // The desktop app and the phone show it as a chat without a project only then.
    const repoId = folderWorkspaceRepoId(GROUP)
    expect(isThreadWorktree({ id: `folder:${workspaceId}`, repoId, path: folderPath })).toBe(true)
  }
  // No agent can move a chat's folder away and put a link there.
  expect(lstatSync(dirname(one.folderPath)).mode & 0o1000).toBe(0o1000)

  await expect(
    start('mia', () => {
      throw new Error('the disk is full')
    })
  ).rejects.toThrow('the disk is full')
  expect(readdirSync(dirname(one.folderPath))).toHaveLength(2)
  // A program in a chat or terminal is nobody, so there is no folder to choose.
  const create = vi.fn()
  await expect(createThreadWorkspace(store, create)).rejects.toThrow('signed-in')
  expect(create).not.toHaveBeenCalled()
})

it("lists a person's chats as one project, and only chats that are in their own folder", () => {
  const [first, second] = [
    '11111111-1111-4111-8111-111111111111',
    '22222222-2222-4222-8222-222222222222'
  ]
  const at = (owner: string, id: string): string => `${place.shelf}/${owner}/threads/${id}`
  const folder = (id: string, path: string) => ({ project: `folder:${id}`, path, own: true })
  const moved = folder(first, at('ben', second))
  const inside = folder('docs', `${at('ben', second)}/docs`)
  const repo = { project: 'shop', path: '/workspaces/shop', own: true }
  const all = [
    folder(first, at('mia', first)),
    folder(second, at('mia', second)),
    moved,
    inside,
    repo
  ]
  expect(withOwnChats(all)).toEqual([
    moved,
    inside,
    repo,
    { project: 'no-project:mia', path: `${place.shelf}/mia`, own: true }
  ])
  expect(chatsByPerson(all)).toEqual(
    new Map([['mia', new Set([`folder:${first}`, `folder:${second}`])]])
  )
})

it("opens nothing there but each person's own chats, also where nobody has any yet", () => {
  const at = (project: string, ...path: string[]) => ({
    project,
    path: join(place.shelf, ...path),
    own: true
  })
  const plan = planTeamFolders(
    [
      at('no-project:mia', 'mia'),
      // Added from within a chat: that chat goes on.
      at('app', 'mia', 'threads', 'chat', 'app'),
      // Git calls any folder a worktree that an agent wants it to.
      at('shop', 'ben'),
      at('shop', 'sam', 'threads'),
      at('no-project:mia', 'sam')
    ],
    [dirname(place.shelf)],
    [place.shelf]
  )
  expect(plan.gates.map(({ path }) => path)).toEqual([join(place.shelf, 'mia')])
  expect(plan.closed.map(({ reason }) => reason)).toEqual(['stray', 'stray', 'stray', 'stray'])
})

it("opens a bot's home to that bot only, whatever Git or a person calls it", () => {
  const home = join(place.bots, 'pip')
  const bot = { project: 'folder:pip', path: home, own: true }
  const others = [
    { project: 'shop', path: home, own: true },
    { project: 'folder:task', path: home, own: false },
    { project: 'folder:docs', path: join(home, 'docs'), own: true }
  ]
  const plan = planTeamFolders([bot, ...others], [dirname(place.bots)], [place.bots])
  expect(plan.gates.map(({ project }) => project)).toEqual(['folder:pip'])
  expect(plan.closed.map(({ reason }) => reason)).toEqual(['stray', 'stray', 'stray'])
})

it.skipIf(platform === 'win32')('takes over a folder that is there, but no link', async () => {
  mkdirSync(join(place.shelf, 'mia', 'threads'), { recursive: true })
  const { folderPath } = await start('mia')
  expect(lstatSync(dirname(folderPath)).mode & 0o7777).toBe(0o1777)
  mkdirSync(join(place.shelf, 'ben'), { recursive: true })
  symlinkSync(dirname(folderPath), join(place.shelf, 'ben', 'threads'))
  await expect(start('ben')).rejects.toThrow("not the server's own folder")
})
