// Orca Team: what a person's terminal needs of the server's data folder, which stays closed to people:
// the shell setup, the `orca` command, the agent plugins and where to report agent status. None of it
// is secret. People get copies in a folder everyone can read and only the server can change.
import { randomUUID } from 'node:crypto'
import { chmod, copyFile, lstat, mkdir, readdir, rename, stat, utimes } from 'node:fs/promises'
import { dirname, join } from 'node:path'

const TOOLS = [
  'shell-wrappers',
  'cli',
  'claude-agent-view',
  'claude-hook-plugin',
  'omp-managed-status-extension',
  'agent-hooks/endpoint.env',
  'agent-hooks/endpoint.curl'
]

/** Links in each person's home lead to these. */
const HOME_TOOLS = [
  ['.orca/agent-hooks', 'agent-hooks'],
  ['.codex/hooks.json', 'codex-hooks.json']
] as const

/** Brings the copies up to date. Files change by replacement, so a program reading one is not cut off. */
export async function publishServerTools(
  userDataPath: string,
  serverHome: string,
  to: string
): Promise<void> {
  await openFolder(to)
  for (const tool of TOOLS) {
    await mirror(join(userDataPath, tool), join(to, tool))
  }
  for (const [from, name] of HOME_TOOLS) {
    await mirror(join(serverHome, from), join(to, 'server-home', name))
  }
}

/** The same text with the server's tool paths replaced by the copies'. */
export function withPublishedTools(text: string, userDataPath: string, to: string): string {
  return TOOLS.reduce((now, tool) => now.replaceAll(join(userDataPath, tool), join(to, tool)), text)
}

async function mirror(from: string, to: string): Promise<void> {
  const source = await lstat(from).catch(() => null)
  if (source?.isDirectory()) {
    await openFolder(to)
    for (const name of await readdir(from)) {
      await mirror(join(from, name), join(to, name))
    }
    return
  }
  if (!source?.isFile()) {
    return
  }
  const copy = await stat(to).catch(() => null)
  if (copy?.size === source.size && Math.abs(copy.mtimeMs - source.mtimeMs) < 1) {
    return
  }
  await openFolder(dirname(to))
  const fresh = `${to}.${randomUUID()}`
  await copyFile(from, fresh)
  await chmod(fresh, source.mode & 0o100 ? 0o755 : 0o644)
  await utimes(fresh, source.atime, source.mtime)
  await rename(fresh, to)
}

async function openFolder(path: string): Promise<void> {
  await mkdir(path, { recursive: true })
  await chmod(path, 0o755)
}
