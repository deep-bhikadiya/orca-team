// Orca Team: each person's own home folder in the server container, with what Orca's agent status needs
// in it: links to the server's hook scripts and Codex hook list, never copies of its other settings.
import { mkdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { SETFACL, runAccountCommand } from './account-commands'
import {
  ORCA_AS,
  PEOPLE_TOOLS,
  SERVER_HOME,
  personFolder,
  personHome,
  personTmp
} from './account-launch'
import { withCodexHookTrust } from './codex-hook-trust'

// Runs as the person, so what it makes is theirs. Anything already there stays.
const SET_UP_HOME = `set -eu
umask 077
mkdir -p -m 700 -- "$1" "$2"
cd "$1"
mkdir -p .orca/terminal-history .claude .codex
link() { [ -e "$2" ] || [ -L "$2" ] || ln -s "$1" "$2"; }
link "$3/server-home/agent-hooks" .orca/agent-hooks
link "$3/server-home/codex-hooks.json" .codex/hooks.json
[ -e .claude.json ] || printf '{"hasCompletedOnboarding":true}' > .claude.json
[ -e .codex/config.toml ] || : > .codex/config.toml`

/** Makes the person's folder. The server owns the outer one, which only that person can enter; what is
 *  in it is theirs, as ssh and others insist. */
export async function preparePersonHome(uid: number): Promise<void> {
  const folder = personFolder(uid)
  await mkdir(folder, { recursive: true, mode: 0o700 })
  await runAccountCommand(SETFACL, [
    '--set',
    `u::rwx,u:${uid}:rwx,g::---,o::---,m::rwx`,
    '--',
    folder
  ])
  await asPerson(uid, SET_UP_HOME, [personHome(uid), personTmp(uid), PEOPLE_TOOLS])
  await trustCodexHooks(uid)
}

/** Codex runs only hooks its config calls trusted, each named by the hook file's path. */
async function trustCodexHooks(uid: number): Promise<void> {
  const server = await readFile(join(SERVER_HOME, '.codex', 'config.toml'), 'utf8').catch(() => '')
  const path = join(personHome(uid), '.codex', 'config.toml')
  const own = await asPerson(uid, 'cat -- "$1"', [path])
  const next = withCodexHookTrust(own, server, SERVER_HOME, personHome(uid))
  if (next !== own) {
    await asPerson(uid, 'umask 077; cat > "$1.new" && mv -- "$1.new" "$1"', [path], next)
  }
}

function asPerson(uid: number, script: string, args: string[], input?: string): Promise<string> {
  return runAccountCommand(
    ORCA_AS,
    [String(uid), '--', '/bin/sh', '-c', script, 'sh', ...args],
    input
  )
}
