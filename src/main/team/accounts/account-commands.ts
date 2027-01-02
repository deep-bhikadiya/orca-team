// Orca Team: the small file commands behind people's accounts.
import { chmod, lstat, readdir, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { spawnProcess } from '@orca/process-host'

export const SETFACL = '/usr/bin/setfacl'

export type AccountCommand = (
  file: string,
  args: string[],
  input?: string | number
) => Promise<string>

/** What the command printed. Its input is a text, or the number of an open file it reads by itself. */
export const runAccountCommand: AccountCommand = (file, args, input) =>
  new Promise((resolve, reject) => {
    const child = spawnProcess({
      program: file,
      args,
      cwd: '/',
      // The account it runs as can read what it is given here, and the server's own holds keys.
      env: { PATH: process.env.PATH, LANG: process.env.LANG, LC_ALL: process.env.LC_ALL },
      stdio: [typeof input === 'number' ? input : 'pipe', 'pipe', 'pipe']
    })
    const printed: Buffer[] = []
    let said = ''
    child.stdout?.on('data', (chunk: Buffer) => printed.push(chunk))
    // A command that never reads its input may be gone before it is written.
    child.stdin?.on('error', () => undefined)
    child.stdin?.end(typeof input === 'string' ? input : '')
    child.stderr?.on('data', (chunk: Buffer) => {
      said = (said + chunk.toString()).slice(0, 2_000)
    })
    child.on('error', reject)
    child.on('close', (code) =>
      code === 0
        ? resolve(Buffer.concat(printed).toString())
        : reject(new Error(`${file} failed (${code}): ${said.trim()}`))
    )
  })

/** People may pass through `folder` to what is open in it, but not list it or open the rest. */
export async function letPeopleThrough(
  folder: string,
  isOpen: (child: string) => boolean
): Promise<void> {
  const uid = process.getuid?.()
  for (const name of await readdir(folder)) {
    const child = join(folder, name)
    const stat = await lstat(child).catch(() => null)
    if (
      stat &&
      !isOpen(child) &&
      !stat.isSymbolicLink() &&
      stat.uid === uid &&
      (stat.mode & 0o077) !== 0
    ) {
      await chmod(child, stat.mode & 0o700)
    }
  }
  await chmod(folder, 0o711)
}

/** Whoever may write in a folder can then move or remove only what is theirs. */
export async function keepSticky(folder: string): Promise<void> {
  await chmod(folder, ((await stat(folder)).mode & 0o777) | 0o1000)
}
