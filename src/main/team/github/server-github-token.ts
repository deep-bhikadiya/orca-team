// Orca Team: the GitHub sign-in of the server itself, which only its owner uses, and only while they have
// connected no account of their own.
import { homedir } from 'node:os'
import { ghExecFileAsync } from '../../git/command-runner/hosted-cli/gh-exec-file'

const KEEP_MS = 60_000

let read: { at: number; token: Promise<string | undefined> } | null = null

/** One push asks several times. */
export function serverGithubToken(): Promise<string | undefined> {
  if (!read || Date.now() - read.at > KEEP_MS) {
    read = { at: Date.now(), token: readToken() }
  }
  return read.token
}

async function readToken(): Promise<string | undefined> {
  try {
    // In a project folder gh would run under the project's account, which has no sign-in.
    const { stdout } = await ghExecFileAsync(['auth', 'token', '--hostname', 'github.com'], {
      cwd: homedir(),
      timeout: 5_000
    })
    return stdout.trim() || undefined
  } catch {
    return undefined
  }
}
