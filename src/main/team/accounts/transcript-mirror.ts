// Orca Team: the server's view of what people's agents wrote down. Agents save each conversation in the
// person's own home, for that person only. The server keeps a second name for every such file at the
// same place in its own home, where Orca looks, so nothing it reads can be swapped for another file.
import { randomUUID } from 'node:crypto'
import { constants, watch, type FSWatcher } from 'node:fs'
import { link, lstat, mkdir, open, readdir, rename, unlink, writeFile } from 'node:fs/promises'
import { dirname, join, relative } from 'node:path'
import { runKeyedSerializedOperation } from '../../../shared/concurrency/keyed-serialized-operations'
import { SETFACL, runAccountCommand } from './account-commands'
import { ORCA_AS, SERVER_HOME, isProjectAccount, personHome } from './account-launch'

export const TRANSCRIPT_FOLDERS = ['.claude/projects', '.codex/sessions']
const SETTLE_MS = 50
const MOVED_FROM = '.orca/moved-chats'

type Tree = { from: string; to: string; uid: number }

export async function mirrorTranscripts(uid: number): Promise<void> {
  for (const folder of TRANSCRIPT_FOLDERS) {
    const tree = { uid, from: join(personHome(uid), folder), to: join(SERVER_HOME, folder) }
    await asPerson(uid, ['/bin/mkdir', '-p', '-m', '700', '--', tree.from])
    // The server may pass through the home to this folder; it sees nothing else there.
    const through = [personHome(uid), dirname(tree.from)]
    await asPerson(uid, [SETFACL, '-m', `u:${process.getuid?.()}:x`, '--', ...through])
    await letServerRead(uid, [tree.from], true)
    await followOnce(tree, tree.from, (await lstat(tree.from)).ino, false)
  }
}

/** Gives the owner's new home the conversations from when everyone used the server's account. */
export async function adoptServerTranscripts(uid: number): Promise<void> {
  for (const folder of TRANSCRIPT_FOLDERS) {
    const [from, to] = [join(SERVER_HOME, folder), join(personHome(uid), folder)]
    if (!(await lstat(from).catch(() => null))) {
      continue
    }
    const both = ['-R', '-P', '-m', `u:${uid}:rwX,u:${process.getuid?.()}:rwX`, '--']
    await runAccountCommand(SETFACL, [...both, from])
    for (const entry of await readdir(from, { recursive: true, withFileTypes: true })) {
      const path = join(entry.parentPath, entry.name)
      const own = join(to, relative(from, path))
      if (entry.isDirectory()) {
        await mkdir(own, { recursive: true, mode: 0o700 })
        await runAccountCommand(SETFACL, [...both, own])
      } else if (entry.isFile()) {
        await link(path, own).catch(report)
      }
    }
  }
}

// Runs as the person, so nothing they put in the way can lead the server elsewhere. A copy they have is kept
// only if it is theirs to write and whole: a shorter one is older or cut off. One for a terminal must be
// just as long: a longer one went on without the conversation. Whatever isn't in the new copy gets a name of
// its own, because it may be all that is left of what they did.
const KEEP_TRANSCRIPT = `set -eu
umask 077
mkdir -p -- "$1"
if [ -f "$2" ] && [ ! -L "$2" ] && [ -O "$2" ] && [ "$(wc -c < "$2")" "$4" "$3" ]; then exit 0; fi
rm -rf -- "$2.new"
cat > "$2.new"
begins_like() { [ -f "$1" ] && [ ! -L "$1" ] && head -c "$(($(wc -c < "$1")))" "$2" | cmp -s - "$1"; }
if { [ -e "$2" ] || [ -L "$2" ]; } && ! begins_like "$2" "$2.new"; then
  old="$2.old"
  count=1
  while [ -e "$old" ] || [ -L "$old" ]; do
    count=$((count + 1))
    old="$2.old.$count"
  done
  mv -- "$2" "$old"
fi
mv -- "$2.new" "$2"`

/** One copy of a conversation at a time, so no two write the same new file. */
const copying = new Map<string, Promise<void>>()

/** Gives an account its own copy of a conversation that is the server's or one of the accounts' in `from`,
 *  and follows that one from now on. `file` is relative to a home. Anyone else's stays theirs. */
export function handOverTranscript(
  uid: number,
  file: string,
  from: readonly number[]
): Promise<void> {
  return runKeyedSerializedOperation(copying, file, async () => {
    const copy = await copyTranscript(uid, file, from)
    if (!copy) {
      return
    }
    const holders = await holdersOf(file, copy.ino, from, uid)
    await noteHolders(file, holders)
    await take(copy.tree, copy.path, false, from)
    if ((await lstat(join(SERVER_HOME, file))).uid !== uid) {
      throw new Error(`the server does not follow the copy in the home of ${uid}`)
    }
    await setAside(file, holders)
  })
}

/** The same copy, for reading along: the conversation itself stays its owner's. */
export function lendTranscript(uid: number, file: string, owner: number): Promise<void> {
  return runKeyedSerializedOperation(copying, file, async () => {
    await copyTranscript(uid, file, [owner])
  })
}

/** A copy for a person's terminal, as the project has it now. What the project was only lent goes on in its
 *  owner's home, and the server's name leads there: they get no more of it than the project got. */
export function copyForTerminal(uid: number, file: string, project: number): Promise<void> {
  return runKeyedSerializedOperation(copying, file, async () => {
    const own = join(SERVER_HOME, file)
    const isProjects = (await lstat(own).catch(() => null))?.uid === project
    const source = isProjects ? own : join(personHome(project), file)
    if (!(await copyTranscript(uid, file, [project], { source, asItIsNow: true }))) {
      throw new Error("Part of this chat's saved conversation is missing in its project.")
    }
  })
}

async function copyTranscript(
  uid: number,
  file: string,
  from: readonly number[],
  { source = join(SERVER_HOME, file), asItIsNow = false } = {}
): Promise<{ tree: Tree; path: string; ino: number } | null> {
  const folder = TRANSCRIPT_FOLDERS.find((name) => file.startsWith(`${name}/`))
  const theirs = join(personHome(uid), file)
  const known = await lstat(source).catch(() => null)
  if (!folder || !known?.isFile() || known.uid === uid || !from.includes(known.uid)) {
    return null
  }
  const copy = [dirname(theirs), theirs, String(known.size), asItIsNow ? '-eq' : '-ge']
  const script = ['/bin/sh', '-c', KEEP_TRANSCRIPT, 'sh', ...copy]
  // The copy reads the file itself, so it can't end early and look complete if the server stops.
  // Without waiting: a pipe put in its place would never open.
  const saved = await open(source, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    // In a project's home its programs could have put another file there since.
    const opened = await saved.stat()
    if (opened.ino !== known.ino || opened.dev !== known.dev) {
      throw new Error(`${source} was replaced just now`)
    }
    await runAccountCommand(ORCA_AS, [String(uid), '--', ...script], saved.fd)
  } finally {
    await saved.close()
  }
  const tree = { uid, from: join(personHome(uid), folder), to: join(SERVER_HOME, folder) }
  await letServerRead(uid, wayTo(tree.from, theirs), false)
  // The server's may be the only whole one.
  if (((await lstat(theirs).catch(() => null))?.size ?? 0) < known.size) {
    throw new Error(`the copy in the home of ${uid} is shorter`)
  }
  return { tree, path: theirs, ino: known.ino }
}

/** What is below `root` on the way to `path`, and `path` itself. */
function wayTo(root: string, path: string): string[] {
  const names = relative(root, path).split('/')
  return names.map((_name, index) => join(root, ...names.slice(0, index + 1)))
}

/** The accounts with the conversation itself in their home, not a copy. */
async function holdersOf(
  file: string,
  ino: number,
  from: readonly number[],
  uid: number
): Promise<number[]> {
  const holders: number[] = []
  for (const account of from) {
    if (account === uid || account === process.getuid?.()) {
      continue
    }
    if ((await lstat(join(personHome(account), file)).catch(() => null))?.ino === ino) {
      holders.push(account)
    }
  }
  return holders
}

/** Going back to v0.1.10 gives each conversation back to the person it was moved from (see
 *  docs/orca-team/separate-accounts.md). Kept where only the server can write: with a note of their own
 *  making, a person would be given anyone's conversation. */
async function noteHolders(file: string, holders: readonly number[]): Promise<void> {
  for (const person of holders.filter((account) => !isProjectAccount(account))) {
    const note = join(SERVER_HOME, MOVED_FROM, String(person), file)
    await mkdir(dirname(note), { recursive: true, mode: 0o700 })
    await writeFile(note, '')
  }
}

/** A person's own `claude --resume` would go on with the copy they had, which nothing follows any more.
 *  A Codex file stays: other conversations of theirs may have been forked from it, and read it. */
async function setAside(file: string, holders: readonly number[]): Promise<void> {
  if (!file.startsWith('.claude/')) {
    return
  }
  for (const account of holders) {
    const old = join(personHome(account), file)
    await asPerson(account, ['/bin/mv', '-f', '--', old, `${old}.moved`]).catch(report)
  }
}

/** Follows what an account's Codex saved a moment ago, before the watcher tells of it. */
export async function followNewestCodexFiles(uid: number): Promise<void> {
  const from = join(personHome(uid), '.codex/sessions')
  const tree = { uid, from, to: join(SERVER_HOME, '.codex/sessions') }
  // By year, month and day.
  for (let folder = from; ;) {
    const entries = await readdir(folder, { withFileTypes: true })
    for (const entry of entries.filter((found) => found.isFile())) {
      await take(tree, join(folder, entry.name), true)
    }
    const newest = entries
      .filter((entry) => entry.isDirectory())
      .map(({ name }) => name)
      .toSorted()
      .at(-1)
    if (newest === undefined) {
      return
    }
    folder = join(folder, newest)
    await letServerRead(uid, [folder], false)
  }
}

/** Before an account's home is made anew. A new folder can get the number of one that was followed, and
 *  would then count as followed already. */
export function stopFollowing(uid: number): void {
  for (const [key, watcher] of followed) {
    if (key.startsWith(`${personHome(uid)}/`)) {
      watcher?.close()
      followed.delete(key)
    }
  }
}

/** One that failed is not followed, so the next try starts over without leaving a second watcher. */
async function followOnce(tree: Tree, folder: string, ino: number, isNew: boolean): Promise<void> {
  const key = `${folder}:${ino}`
  if (followed.has(key)) {
    return
  }
  followed.set(key, null)
  try {
    if (isNew) {
      await letServerRead(tree.uid, [folder], true)
    }
    await follow(tree, folder, isNew, (watcher) => followed.set(key, watcher))
  } catch (error) {
    followed.delete(key)
    throw error
  }
}

async function follow(
  tree: Tree,
  folder: string,
  isNew: boolean,
  started: (watcher: FSWatcher) => void
): Promise<void> {
  const waiting = new Map<string, NodeJS.Timeout>()
  const watcher = watch(folder, (_event, name) => {
    if (name && !waiting.has(name)) {
      const settle = (): void => {
        waiting.delete(name)
        take(tree, join(folder, name), true).catch(report)
      }
      waiting.set(name, setTimeout(settle, SETTLE_MS))
    }
  }).on('error', () => undefined)
  started(watcher)
  const names = await readdir(folder).catch((error: unknown) => {
    watcher.close()
    throw error
  })
  for (const name of names) {
    await take(tree, join(folder, name), isNew).catch(report)
  }
}

const followed = new Map<string, FSWatcher | null>()
/** The server's name for each conversation, and the account it belongs to. */
const owners = new Map<string, number>()
/** One change of a name at a time, so what was checked still holds. */
const naming = new Map<string, Promise<void>>()

export function transcriptOwner(path: string): number | undefined {
  return owners.get(path)
}

/** `from` are the accounts whose conversation of the same name this one takes over from. */
async function take(
  tree: Tree,
  path: string,
  isNew: boolean,
  from: readonly number[] = []
): Promise<void> {
  const mayReplace = (uid: number): boolean => uid === tree.uid || from.includes(uid)
  const stat = await lstat(path).catch(() => null)
  if (stat?.isDirectory()) {
    await followOnce(tree, path, stat.ino, isNew)
    return
  }
  // One that is handed over may also be compressed: Codex does that with older ones.
  if (!stat?.isFile() || !(path.endsWith('.jsonl') || from.length > 0)) {
    return
  }
  const own = join(tree.to, relative(tree.from, path))
  const known = await lstat(own).catch(() => null)
  // An existing name for someone else's conversation, or for this one already.
  if (known && (known.ino === stat.ino || !mayReplace(known.uid))) {
    if (known.ino === stat.ino) {
      owners.set(own, tree.uid)
    }
    return
  }
  if (isNew) {
    await letServerRead(tree.uid, [path], false)
  }
  await mkdir(dirname(own), { recursive: true, mode: 0o700 })
  const fresh = `${own}.${randomUUID()}`
  await link(path, fresh)
  await runKeyedSerializedOperation(naming, own, async () => {
    // Either name may have become something else since.
    const linked = await lstat(fresh)
    const now = await lstat(own).catch(() => null)
    if (linked.isFile() && linked.uid === tree.uid && (!now || mayReplace(now.uid))) {
      owners.set(own, tree.uid)
      await rename(fresh, own)
    }
  })
  // Renaming over another name of the same file leaves both.
  await unlink(fresh).catch(() => undefined)
}

/** Agents save files for their own account only, whatever the folder says. */
function letServerRead(uid: number, paths: readonly string[], deep: boolean): Promise<string> {
  const rule = `u:${process.getuid?.()}:rwX`
  return asPerson(uid, [SETFACL, ...(deep ? ['-R', '-P'] : ['-P']), '-m', rule, '--', ...paths])
}

function asPerson(uid: number, command: string[]): Promise<string> {
  return runAccountCommand(ORCA_AS, [String(uid), '--', ...command])
}

function report(error: unknown): void {
  console.warn('[team] could not follow an agent conversation:', error)
}
