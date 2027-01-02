// Orca Team: with separate accounts, the programs of a bot or a project can put a link anywhere in its folder, and
// the server would follow it with its own rights, also into its private files. Here the server goes to a file one
// folder at a time and never through a link, so what was checked can't be swapped before it is used. A link that
// stays in the folder works as ever.
import { randomUUID } from 'node:crypto'
import { constants, type Dirent } from 'node:fs'
import {
  lstat,
  mkdir,
  open,
  readFile,
  readdir,
  realpath,
  rename,
  unlink,
  type FileHandle
} from 'node:fs/promises'
import { basename, dirname, join, relative, resolve } from 'node:path'
import { folderAccountOf, readFolderAccounts } from '@orca/process-host/folder-accounts'
import { getDiskBaselineSignature } from '#shared/file-write/disk-baseline-signature'
import { isDefinitiveAbsence } from '#shared/errors/definitive-filesystem-absence'
import { errnoCodeOrUnknown } from '#shared/errors/errno-code'
import { isPathInsideOrEqual } from '#shared/file-access/cross-platform-path'
import type { BotHomeFilesystem } from '../../bots/workspaces/bot-home'
import { runSerializedLocalFileWrite } from '../../filesystem/local-file-io/local-disk-write-precondition'
import { BOT_HOMES, areTeamAccountsEnabled } from './given-files'

const { O_CREAT, O_DIRECTORY, O_EXCL, O_NOFOLLOW, O_NONBLOCK, O_RDONLY, O_WRONLY } = constants
/** Linux only, and not in Node's list: a folder to go on from, which needs no right to list it. */
const O_PATH = 0o10000000

class LeavesFolder extends Error {
  constructor(path: string) {
    super(`${path} is a link that leads out of its folder, so the server leaves it alone.`)
  }
}

/** The bot's home or the project's folder that `path` is in, if its programs have an account of their own. */
function accountFolder(path: string): string | undefined {
  if (!areTeamAccountsEnabled()) {
    return undefined
  }
  const full = resolve(path)
  if (full.startsWith(`${BOT_HOMES}/`)) {
    return join(BOT_HOMES, relative(BOT_HOMES, full).split('/')[0] ?? '')
  }
  const accounts = readFolderAccounts()
  return accounts ? folderAccountOf(full, accounts)?.path : undefined
}

/** Where `path` leads, links followed. Throws when that is out of `folder`, or nowhere. */
async function settled(folder: string, path: string): Promise<string> {
  const rest: string[] = []
  for (let at = resolve(path); ; at = dirname(at)) {
    if (await unlessAbsent(lstat(at))) {
      // Undefined for a link to nothing: writing there would make the file it names.
      const real = await unlessAbsent(realpath(at))
      if (real === undefined || !isPathInsideOrEqual(await topOf(folder), join(real, ...rest))) {
        throw new LeavesFolder(path)
      }
      return join(real, ...rest)
    }
    rest.unshift(basename(at))
    if (at === folder) {
      return resolve(path)
    }
  }
}

/** The folder's own name counts as it is: a link in its place leads out of it. */
const topOf = async (folder: string): Promise<string> =>
  join(await realpath(dirname(folder)), basename(folder))

const unlessAbsent = <T>(found: Promise<T>): Promise<T | undefined> =>
  found.catch((error: unknown) => {
    if (isDefinitiveAbsence(error)) {
      return undefined
    }
    throw error
  })

/** Throws when `path` leads out of its bot's home or project by now. For code that then goes there itself. */
export async function refuseLinkOut(path: string): Promise<void> {
  const folder = accountFolder(path)
  if (folder) {
    await settled(folder, path)
  }
}

const below = (folder: FileHandle): string => `/proc/self/fd/${folder.fd}`

async function enter(path: string, makes: boolean): Promise<FileHandle> {
  const flags = O_PATH | O_DIRECTORY | O_NOFOLLOW
  return open(path, flags).catch(async (error: unknown) => {
    if (!makes || errnoCodeOrUnknown(error) !== 'ENOENT') {
      throw error
    }
    await mkdir(path).catch(unlessThere)
    return open(path, flags)
  })
}

const unlessThere = (error: unknown): void => {
  if (errnoCodeOrUnknown(error) !== 'EEXIST') {
    throw error
  }
}

type Reach = { makes?: boolean; linkItself?: boolean }

/** Runs `act` with a name for `path` that no link can turn into another file's, and with where it really is. */
async function reach<T>(
  folder: string,
  path: string,
  act: (at: string, real: string) => T | Promise<T>,
  { makes = false, linkItself = false }: Reach = {}
): Promise<T> {
  const real = linkItself
    ? join(await settled(folder, dirname(path)), basename(path))
    : await settled(folder, path)
  const top = await topOf(folder)
  const names = relative(top, real).split('/').filter(Boolean)
  const last = names.pop()
  let at = await enter(top, false)
  try {
    for (const name of names) {
      const next = await enter(join(below(at), name), makes)
      await at.close()
      at = next
    }
    return await act(`${below(at)}/${last ?? '.'}`, real)
  } finally {
    await at.close()
  }
}

/** Runs `act` with a name for the file at `path`, or for a new one there, that no link can turn into another folder's. */
export async function onOwnPath<T>(path: string, act: (at: string) => T): Promise<T> {
  const folder = accountFolder(path)
  return folder ? reach(folder, path, act) : act(path)
}

async function openReal(path: string): Promise<FileHandle> {
  // Without waiting: a pipe in its place would never open.
  const file = await open(path, O_RDONLY | O_NOFOLLOW | O_NONBLOCK)
  if (!(await file.stat()).isFile()) {
    await file.close()
    throw new Error(`${path} is not a file`)
  }
  return file
}

/** As `open(path, 'r')`. Outside every such folder, as in a chat's own one, no link counts: it could lead into
 *  any folder by now, also of a bot or a project that nobody checked. */
export async function openOwnFile(path: string): Promise<FileHandle> {
  if (!areTeamAccountsEnabled()) {
    return open(path, 'r')
  }
  const full = resolve(path)
  const folder = accountFolder(full)
  if (folder && isPathInsideOrEqual(folder, full)) {
    return reach(folder, full, openReal)
  }
  return reach('/', full, (at, real) => {
    if (real !== full) {
      throw new LeavesFolder(path)
    }
    return openReal(at)
  })
}

/** Runs `act` with a name for the file at `path` that stays that file's, or with an empty one, which no file has,
 *  when it doesn't open. Without separate accounts the name is `path`. */
export async function onOwnFile<T>(path: string, act: (at: string) => Promise<T>): Promise<T> {
  if (!areTeamAccountsEnabled()) {
    return act(path)
  }
  const file = await openOwnFile(path).catch(() => null)
  try {
    return await act(file ? below(file) : '')
  } finally {
    await file?.close()
  }
}

/** As `readFile(path, 'utf8')`. */
export async function readOwnText(path: string): Promise<string> {
  const folder = accountFolder(path)
  return folder ? String(await readReal(folder, path)) : readFile(path, 'utf8')
}

/** As `readdir(path, { withFileTypes: true })`. */
export async function readOwnFolder(path: string): Promise<Dirent[]> {
  const folder = accountFolder(path)
  return folder ? reach(folder, path, listReal) : readdir(path, { withFileTypes: true })
}

/** What is in a folder. A link counts as a file, which doesn't open when it leads out. */
export async function ownEntries(path: string): Promise<{ name: string; isFolder: boolean }[]> {
  const entries = await readOwnFolder(path)
  return entries.map((entry) => ({ name: entry.name, isFolder: entry.isDirectory() }))
}

/** As `mkdir(path, { recursive: true })`. */
export async function makeOwnFolder(path: string): Promise<void> {
  const folder = accountFolder(path)
  await (folder ? makeReal(folder, path) : mkdir(path, { recursive: true }))
}

const makeReal = (folder: string, path: string): Promise<void> =>
  reach(folder, path, async (at) => void (await (await enter(at, true)).close()), { makes: true })

/** Runs `act` with a name for what is at `path` itself, a link too, that no link can turn into another's. */
export async function onOwnEntry<T>(path: string, act: (at: string) => Promise<T>): Promise<T> {
  const folder = accountFolder(path)
  return folder ? reach(folder, path, act, { linkItself: true }) : act(path)
}

async function listReal(path: string): Promise<Dirent[]> {
  const found = await open(path, O_RDONLY | O_DIRECTORY | O_NOFOLLOW)
  try {
    return await readdir(below(found), { withFileTypes: true })
  } finally {
    await found.close()
  }
}

/** Whether what was found at `path` really belongs to the bot or project it was found in, or both to none. */
export function isOfSameFolder(path: string, real: string): boolean {
  const [one, other] = [accountFolder(path), accountFolder(real)]
  if (one === other) {
    return true
  }
  const accounts = one && other ? readFolderAccounts() : null
  return (
    accounts !== null &&
    folderAccountOf(path, accounts)?.account === folderAccountOf(real, accounts)?.account
  )
}

const readReal = (folder: string, path: string): Promise<Buffer> =>
  reach(folder, path, async (at) => readAndClose(await openReal(at)))

async function readAndClose(file: FileHandle): Promise<Buffer> {
  try {
    return await file.readFile()
  } finally {
    await file.close()
  }
}

/** A new file in place of the old one, which may be an agent's own that the server can't change. */
async function replace(at: string, bytes: string | Uint8Array): Promise<void> {
  const fresh = join(dirname(at), `.${randomUUID()}.tmp`)
  try {
    await write(fresh, bytes)
    await rename(fresh, at)
  } catch (error) {
    await unlink(fresh).catch(() => undefined)
    throw error
  }
}

async function write(at: string, bytes: string | Uint8Array): Promise<void> {
  const file = await open(at, O_WRONLY | O_CREAT | O_EXCL | O_NOFOLLOW, 0o666)
  try {
    await file.writeFile(bytes)
    await file.sync()
  } finally {
    await file.close()
  }
}

/** The same for a bot's home; anywhere else, and without separate accounts, `plain` does it all. */
export function withoutLinksOut(plain: BotHomeFilesystem): BotHomeFilesystem {
  const either =
    <A extends unknown[], T>(
      guarded: (folder: string, path: string, ...rest: A) => Promise<T>,
      usual: (path: string, ...rest: A) => Promise<T>
    ) =>
    async (path: string, ...rest: A): Promise<T> => {
      const folder = accountFolder(path)
      return folder ? guarded(folder, path, ...rest) : usual(path, ...rest)
    }
  const overwrite = (folder: string, path: string, bytes: Uint8Array): Promise<void> =>
    reach(folder, path, (at) => replace(at, bytes))
  return {
    readText: either(
      (folder, path) => readReal(folder, path).then(String, () => null),
      plain.readText
    ),
    readBytes: either((folder, path) => readReal(folder, path).catch(() => null), plain.readBytes),
    listNames: either(
      (folder, path) =>
        reach(folder, path, listReal).then(
          (entries) => entries.map(({ name }) => name),
          () => []
        ),
      plain.listNames
    ),
    statFile: either(
      (folder, path) =>
        reach(folder, path, (at) => lstat(at)).then(
          ({ size, mtimeMs, ctimeMs, ino }) => ({ size, mtimeMs, ctimeMs, ino }),
          () => null
        ),
      plain.statFile
    ),
    fileMissing: either(
      (folder, path) =>
        reach(folder, path, (at) => lstat(at)).then(() => false, isDefinitiveAbsence),
      plain.fileMissing
    ),
    writeBytes: either(overwrite, plain.writeBytes),
    replaceBytes: either(overwrite, plain.replaceBytes),
    writeText: either(async (folder, path, text, options?: { exclusive?: boolean }) => {
      if (!options?.exclusive) {
        await reach(folder, path, (at) => replace(at, text))
        return true
      }
      return reach(folder, path, (at) => write(at, text)).then(
        () => true,
        (error: unknown) => {
          if (errnoCodeOrUnknown(error) === 'EEXIST' || error instanceof LeavesFolder) {
            return false
          }
          throw error
        }
      )
    }, plain.writeText),
    replaceText: either(
      (folder, path, expected: string, text: string) =>
        reach(folder, path, (at, real) =>
          // The lock that an editor's save of the same file takes.
          runSerializedLocalFileWrite(
            real,
            async () => {
              const now = String(await readAndClose(await openReal(at)))
              const isSame = getDiskBaselineSignature(now) === getDiskBaselineSignature(expected)
              if (isSame) {
                await replace(at, text)
              }
              return isSame
            },
            () => false
          )
        ),
      plain.replaceText
    ),
    reserveDirectory: either(async (folder, path) => {
      if (resolve(path) !== folder) {
        return reach(folder, path, (at) => mkdir(at).then(() => true, isTaken), { makes: true })
      }
      await mkdir(dirname(folder), { recursive: true, mode: 0o711 })
      // Its people are let in once it is listed.
      return mkdir(folder, { mode: 0o700 }).then(() => true, isTaken)
    }, plain.reserveDirectory),
    makeDirectory: either(makeReal, plain.makeDirectory),
    removeTree: either(async (folder, path) => {
      const { removeBotHome, removeInside } = await import('./bot-home-removal.js')
      return resolve(path) === folder
        ? removeBotHome(folder)
        : reach(folder, path, removeInside, { linkItself: true })
    }, plain.removeTree)
  }
}

const isTaken = (error: unknown): false => {
  unlessThere(error)
  return false
}
