// Orca Team: the small file commands behind people's accounts.
import { chmod, lstat, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { spawnProcess } from '@orca/process-host'

export const SETFACL = '/usr/bin/setfacl'

export type AccountCommand = (file: string, args: string[]) => Promise<void>

export const runAccountCommand: AccountCommand = (file, args) =>
  new Promise((resolve, reject) => {
    const child = spawnProcess({ program: file, args, stdio: ['ignore', 'ignore', 'pipe'] })
    let said = ''
    child.stderr?.on('data', (chunk: Buffer) => {
      said = (said + chunk.toString()).slice(0, 2_000)
    })
    child.on('error', reject)
    child.on('close', (code) =>
      code === 0 ? resolve() : reject(new Error(`${file} failed (${code}): ${said.trim()}`))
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
