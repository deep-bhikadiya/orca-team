// Orca Team: the server's view of what people's agents wrote down. Agents save each conversation in the
// person's own home, for that person only. The server keeps a second name for every such file at the
// same place in its own home, where Orca looks, so nothing it reads can be swapped for another file.
import { randomUUID } from 'node:crypto'
import { watch } from 'node:fs'
import { link, lstat, mkdir, readFile, readdir, rename, unlink } from 'node:fs/promises'
import { dirname, join, relative } from 'node:path'
import { SETFACL, runAccountCommand } from './account-commands'
import { ORCA_AS, SERVER_HOME, personHome } from './account-launch'

export const TRANSCRIPT_FOLDERS = ['.claude/projects', '.codex/sessions']
const SETTLE_MS = 50

type Tree = { from: string; to: string; uid: number }

export async function mirrorTranscripts(uid: number): Promise<void> {
  for (const folder of TRANSCRIPT_FOLDERS) {
    const tree = { uid, from: join(personHome(uid), folder), to: join(SERVER_HOME, folder) }
    await asPerson(uid, ['/bin/mkdir', '-p', '-m', '700', '--', tree.from])
    // The server may pass through the home to this folder; it sees nothing else there.
    const through = [personHome(uid), dirname(tree.from)]
    await asPerson(uid, [SETFACL, '-m', `u:${process.getuid?.()}:x`, '--', ...through])
    await letServerRead(uid, tree.from, true)
    await follow(tree, tree.from, false)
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

// Runs as the person, so nothing they put in the way can lead the server elsewhere.
const KEEP_TRANSCRIPT = `set -eu
umask 077
mkdir -p -- "$1"
[ -e "$2" ] || { cat > "$2.new" && mv -- "$2.new" "$2"; }`

/** Gives the person their own copy of a conversation the server has, and follows that one from now on.
 *  `file` is relative to a home. Another person's conversation stays theirs. */
export async function handOverTranscript(uid: number, file: string): Promise<void> {
  const folder = TRANSCRIPT_FOLDERS.find((name) => file.startsWith(`${name}/`))
  const [own, theirs] = [join(SERVER_HOME, file), join(personHome(uid), file)]
  const known = await lstat(own).catch(() => null)
  if (!folder || !known?.isFile() || known.uid !== process.getuid?.()) {
    return
  }
  const kept = await lstat(theirs).catch(() => null)
  if (kept?.ino === known.ino) {
    return
  }
  const script = ['/bin/sh', '-c', KEEP_TRANSCRIPT, 'sh', dirname(theirs), theirs]
  await runAccountCommand(ORCA_AS, [String(uid), '--', ...script], await readFile(own, 'utf8'))
  const tree = { uid, from: join(personHome(uid), folder), to: join(SERVER_HOME, folder) }
  const [first] = relative(tree.from, theirs).split('/')
  await letServerRead(uid, join(tree.from, first), true)
  await take(tree, theirs, true, true)
}

async function follow(tree: Tree, folder: string, isNew: boolean): Promise<void> {
  const waiting = new Map<string, NodeJS.Timeout>()
  watch(folder, (_event, name) => {
    if (name && !waiting.has(name)) {
      const settle = (): void => {
        waiting.delete(name)
        take(tree, join(folder, name), true).catch(report)
      }
      waiting.set(name, setTimeout(settle, SETTLE_MS))
    }
  }).on('error', () => undefined)
  for (const name of await readdir(folder)) {
    await take(tree, join(folder, name), isNew).catch(report)
  }
}

const followed = new Set<string>()
/** The server's name for each conversation, and the account it belongs to. */
const owners = new Map<string, number>()

export function transcriptOwner(path: string): number | undefined {
  return owners.get(path)
}

async function take(tree: Tree, path: string, isNew: boolean, isHandedOver = false): Promise<void> {
  const stat = await lstat(path).catch(() => null)
  if (stat?.isDirectory()) {
    const key = `${path}:${stat.ino}`
    if (!followed.has(key)) {
      followed.add(key)
      if (isNew) {
        await letServerRead(tree.uid, path, true)
      }
      await follow(tree, path, isNew)
    }
    return
  }
  if (!stat?.isFile() || !path.endsWith('.jsonl')) {
    return
  }
  const own = join(tree.to, relative(tree.from, path))
  const known = await lstat(own).catch(() => null)
  // An existing name for someone else's conversation, or for this one already.
  if (known && (known.ino === stat.ino || (known.uid !== tree.uid && !isHandedOver))) {
    if (known.ino === stat.ino) {
      owners.set(own, tree.uid)
    }
    return
  }
  if (isNew) {
    await letServerRead(tree.uid, path, false)
  }
  await mkdir(dirname(own), { recursive: true, mode: 0o700 })
  const fresh = `${own}.${randomUUID()}`
  await link(path, fresh)
  const linked = await lstat(fresh)
  // The path may have become something else since; what was linked can't.
  if (linked.isFile() && linked.uid === tree.uid) {
    owners.set(own, tree.uid)
    await rename(fresh, own)
  }
  // Renaming over another name of the same file leaves both.
  await unlink(fresh).catch(() => undefined)
}

/** Agents save files for their own account only, whatever the folder says. */
function letServerRead(uid: number, path: string, deep: boolean): Promise<string> {
  const rule = `u:${process.getuid?.()}:rwX`
  return asPerson(uid, [SETFACL, ...(deep ? ['-R', '-P'] : ['-P']), '-m', rule, '--', path])
}

function asPerson(uid: number, command: string[]): Promise<string> {
  return runAccountCommand(ORCA_AS, [String(uid), '--', ...command])
}

function report(error: unknown): void {
  console.warn('[team] could not follow an agent conversation:', error)
}
