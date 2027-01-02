// Orca Team: with separate accounts, bots' homes from before lie in the server's own data, where their accounts can't
// open them. They move once, at the first start with accounts. A home counts as moved from the moment it stands in the new
// place, whole, so a crash before that leaves the bot as it was. Nothing of a bot's is deleted: its old folder is kept.
import { randomUUID } from 'node:crypto'
import { existsSync, lstatSync, readFileSync, readdirSync, renameSync, type Stats } from 'node:fs'
import { chmod, lstat, mkdir, readdir, readlink, rename, symlink, unlink } from 'node:fs/promises'
import { basename, dirname, join, relative } from 'node:path'
import { isPathInsideOrEqual } from '#shared/file-access/cross-platform-path'
import { writeSecureFile } from '#shared/secure-storage/secure-file'
import { claudeProjectBuckets } from '../../ai-vault/scanners/claude/claude-project-dir-encoding'
import {
  parseStoredFile,
  sealEntry,
  serializeStoredFile,
  type StoredFile
} from '../../bots/tools/bot-tool-credential-envelope'
import { botToolCredentialsPath } from '../../bots/tools/bot-tool-credentials'
import { usualBotsRoot } from '../../bots/workspaces/bot-home'
import type { AgentSessionRecordStore } from '../../runtime/agent-session/records/agent-session-record-store'
import type { RuntimeStore } from '../../runtime/construction/runtime-store-contract'
import { teamBotRuntime } from '../bots/team-bot-runtime'
import { runAccountCommand } from './account-commands'
import { BOT_HOMES, SERVER_HOME, areTeamAccountsEnabled } from './account-launch'
import { hasMoved, movedBotPath, noteMoved } from './bot-homes-place'

const TRIES = 3

type Store = Pick<
  RuntimeStore,
  'getBotsIncludingPending' | 'getFolderWorkspaces' | 'updateFolderWorkspace'
>
type Records = Pick<AgentSessionRecordStore, 'listRecords' | 'pinLaunchDirectory' | 'readOnly'>

export type BotHomesMove = {
  /** Where the homes were. */
  from: string
  /** Where Claude keeps the server's own conversations, a folder for each folder it ran in. */
  claudeProjects: string
  store: Store
  records: () => Promise<Records>
}

let moving = Promise.resolve()

/** Resolves once every home that can move has. */
export const botHomesMoved = (): Promise<void> => moving

/** Once at the start of the server, before its bots and projects are used. */
export function startMovingBotHomes(): void {
  const runtime = teamBotRuntime()
  if (!runtime || !areTeamAccountsEnabled()) {
    return
  }
  const { host } = runtime.parts
  moving = moveBotHomes({
    from: usualBotsRoot(),
    claudeProjects: join(SERVER_HOME, '.claude/projects'),
    store: host.requireStore(),
    records: () => host.openAgentSessionRecordStore()
  }).catch((error: unknown) => console.warn("[team] could not move the bots' homes:", error))
}

export async function moveBotHomes(move: BotHomesMove): Promise<void> {
  const { from, store } = move
  const homes = [
    ...store.getBotsIncludingPending().map(({ folder }) => join(from, folder)),
    ...store.getFolderWorkspaces().map(({ folderPath }) => folderPath)
  ].filter((path) => dirname(path) === from)
  const kept = join(dirname(from), 'bots-moved')
  for (const home of new Set(homes)) {
    if (!(await isThere(home))) {
      continue
    }
    try {
      await mkdir(kept, { recursive: true, mode: 0o700 })
      if (hasMoved(basename(home))) {
        // Left by a move that was cut off right here, or made since by an older version of the server.
        putAside(home, kept)
        console.warn(`[team] ${home} is now in ${kept}: that bot's home is in ${BOT_HOMES}.`)
        continue
      }
      await moveHome(home, join(BOT_HOMES, basename(home)), kept)
      console.warn(
        `[team] a bot's home moved from ${home} to ${BOT_HOMES}. Its old folder is kept in ${kept}.`
      )
    } catch (error) {
      console.warn(
        `[team] the bot with its home in ${home} can't work yet, as its home could not be moved to ${BOT_HOMES}. This is tried again at the next start.`,
        error
      )
    }
  }
  if (await isThere(kept)) {
    await followMoves(move)
  }
}

async function moveHome(home: string, target: string, kept: string): Promise<void> {
  if (!(await lstat(home)).isDirectory()) {
    throw new Error(`${home} is not a folder of its own`)
  }
  const name = basename(home)
  const copies = join(BOT_HOMES, '.moving')
  await mkdir(BOT_HOMES, { recursive: true, mode: 0o711 })
  await mkdir(copies, { recursive: true, mode: 0o700 })
  const copy = join(copies, name)
  for (let tries = 1; ; tries++) {
    const before = contents(home)
    await runAccountCommand('/bin/rm', ['-rf', '--', copy])
    try {
      await runAccountCommand('/bin/cp', ['-a', '--', home, copy])
      // Its people are let in once it is listed.
      await chmod(copy, 0o700)
      await pointLinksTo(copy, home, target)
      await runAccountCommand('/bin/sync', ['-f', '--', copy])
    } catch (error) {
      await runAccountCommand('/bin/rm', ['-rf', '--', copy])
      throw error
    }
    // From here to the end nothing else of the server runs, so nothing can be written to the old folder any more.
    if (contents(home) === before) {
      moveCredentials(home, target)
      renameSync(copy, target)
      noteMoved(name)
      putAside(home, kept)
      return
    }
    if (tries === TRIES) {
      await runAccountCommand('/bin/rm', ['-rf', '--', copy])
      throw new Error('its files kept changing')
    }
  }
}

const isThere = (path: string): Promise<boolean> =>
  lstat(path).then(
    () => true,
    () => false
  )

function putAside(home: string, kept: string): void {
  const path = join(kept, basename(home))
  renameSync(home, existsSync(path) ? `${path}-${randomUUID()}` : path)
}

/** All that is in the folder, never through a link, which Node's own `recursive` can follow. */
function* allIn(folder: string): Generator<[path: string, found: Stats]> {
  for (const name of readdirSync(folder)) {
    const path = join(folder, name)
    const found = lstatSync(path)
    yield [path, found]
    if (found.isDirectory()) {
      yield* allIn(path)
    }
  }
}

/** Changes with anything in the folder. */
const contents = (folder: string): string =>
  [...allIn(folder)]
    .map(([path, { ino, size, mtimeMs, ctimeMs }]) =>
      [path, ino, size, mtimeMs, ctimeMs].join('\0')
    )
    .toSorted()
    .join('\n')

/** Links by full path into the old home would lead to the folder that is only kept. */
async function pointLinksTo(copy: string, home: string, target: string): Promise<void> {
  for (const [path, found] of allIn(copy)) {
    const to = found.isSymbolicLink() ? await readlink(path) : ''
    if (to.startsWith('/') && isPathInsideOrEqual(home, to)) {
      await unlink(path)
      await symlink(join(target, relative(home, to)), path)
    }
  }
}

/** They are sealed for the folder they belong to. One that doesn't open stays as it is. */
function moveCredentials(home: string, target: string): void {
  const path = botToolCredentialsPath(home)
  if (!existsSync(path)) {
    return
  }
  const text = readFileSync(path, 'utf8')
  const saved = readCredentials(home, text)
  const stored = Object.fromEntries(
    Object.entries(saved?.stored ?? {}).map(([id, slot]) => [
      id,
      slot.entry ? sealEntry(target, id, slot.entry) : slot
    ])
  )
  const next = saved ? serializeStoredFile({ ...saved, stored }) : text
  writeSecureFile(botToolCredentialsPath(target), next ?? text, { durable: true })
}

function readCredentials(home: string, text: string): StoredFile | null {
  try {
    return parseStoredFile(home, text)
  } catch {
    return null
  }
}

/** What else names a home. Repeated at every start, so one that was cut off is finished. */
async function followMoves({ from, claudeProjects, store, ...move }: BotHomesMove): Promise<void> {
  const workspaces = store.getFolderWorkspaces()
  for (const { id, folderPath } of workspaces) {
    const now = movedBotPath(folderPath)
    if (now) {
      store.updateFolderWorkspace(id, { folderPath: now })
    }
  }
  const records = await move.records()
  const chats = records.readOnly ? [] : records.listRecords()
  const folders = new Set([
    ...workspaces.map(({ folderPath }) => join(from, basename(folderPath))),
    ...chats.map(({ launchDirectory }) => launchDirectory ?? '')
  ])
  for (const folder of folders) {
    const now = movedBotPath(folder)
    if (now) {
      await moveClaudeChats(claudeProjects, folder, now)
    }
  }
  for (const { sessionId, launchDirectory } of chats) {
    const now = launchDirectory && movedBotPath(launchDirectory)
    if (now) {
      await records.pinLaunchDirectory(sessionId, now)
    }
  }
}

/** Claude finds a conversation by the folder it ran in. */
async function moveClaudeChats(projects: string, before: string, now: string): Promise<void> {
  const [target] = claudeProjectBuckets(now)
  for (const bucket of target ? claudeProjectBuckets(before) : []) {
    const old = join(projects, bucket)
    for (const name of (await isThere(old)) ? await readdir(old) : []) {
      const to = join(projects, target ?? '', name)
      if (!(await isThere(to))) {
        await mkdir(dirname(to), { recursive: true, mode: 0o700 })
        await rename(join(old, name), to)
      }
    }
  }
}
