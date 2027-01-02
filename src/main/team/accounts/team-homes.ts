// Orca Team: each person's own home folder in the server container, with what Orca's agent status needs
// in it: links to the server's hook scripts and Codex hook list, never copies of its other settings.
import { chmod, mkdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { nativeChatScratchRootFor } from '../../native-chat/conversation-files/native-chat-scratch-folder'
import { SETFACL, letPeopleThrough, runAccountCommand } from './account-commands'
import {
  BOT_SKILLS,
  GIVEN_FILES,
  ORCA_AS,
  PEOPLE_ROOT,
  PEOPLE_TOOLS,
  QUESTIONS_ACCOUNT,
  SERVER_HOME,
  SHARED_SIGN_INS,
  chatFilesRoot,
  isProjectAccount,
  personFolder,
  personHome,
  personTmp
} from './account-launch'
import { personCodexHome, sharedSignIn } from './added-account-launch'
import { withCodexHookTrust } from './codex-hook-trust'
import { openSignInsTo } from './shared-sign-ins'

// Runs as the person, so what it makes is theirs. Anything already there stays, except for a person's links to
// the team's sign-ins: those are for chats, and signing in with their own subscription would go through them.
const SET_UP_HOME = `set -eu
umask 077
mkdir -p -m 700 -- "$1" "$2"
cd "$1"
mkdir -p .orca/terminal-history .claude .codex
link() { [ -e "$2" ] || [ -L "$2" ] || ln -s "$1" "$2"; }
link "$3/server-home/agent-hooks" .orca/agent-hooks
link "$3/server-home/codex-hooks.json" .codex/hooks.json
if [ -n "$5" ]; then
  link "$4/codex/auth.json" .codex/auth.json
else
  for file in .codex/auth.json .codex-accounts/*/auth.json; do
    case "$(readlink -- "$file")" in "$4"/*) rm -f -- "$file" ;; esac
  done
fi
[ -e .claude.json ] || printf '{"hasCompletedOnboarding":true}' > .claude.json
[ -e .codex/config.toml ] || : > .codex/config.toml`

/** What Claude and Codex are told in every chat of a project, beside the project's own notes. */
export const PROJECT_NOTES = `# Working on this server

Several people can share this project and its chats. You run under an account of its own, and so does a chat
without a project.

- Save files in the folder you start in. Other projects and people's home folders are closed to you.
- \`git\` and \`gh\` use the GitHub account of whoever wrote the last message in the chat. They need no
  sign-in, and there is no token to look for or to set.
- If GitHub refuses, say so to that person. They connect their account in Orca, under Settings > Your
  account, and it needs access to the repository.
- A chat without a project can only read public repositories. For others, suggest a chat in their project.
`

/** The same for a bot, whose home is a folder of its own. */
export const BOT_NOTES = `# Working on this server

You run under an account of your own. Only your person and this server's admins can open your home folder.

- Save your files in your home folder. Projects, other bots' homes and people's home folders are closed to you.
- Work in a project goes to a worker that you start in that project with \`orca\`. It runs under the
  project's account, and you read its report. The skills of projects that you were given are copies.
- \`git\` and \`gh\` use the GitHub account of your person. They need no sign-in, and there is no token to
  look for or to set.
- If GitHub refuses, say so to your person. They connect their account in Orca, under Settings > Your
  account, and it needs access to the repository.
`

let isBots: (account: number) => boolean = () => false

/** Says which accounts are bots'. */
export function setBotAccounts(next: typeof isBots): void {
  isBots = next
}

// Notes that are there already may have been changed on purpose, unless they still are those of a project.
const WRITE_NOTES = `set -eu
umask 077
for file in "$1/.claude/CLAUDE.md" "$1/.codex/AGENTS.md"; do
  [ ! -L "$file" ] || continue
  [ ! -e "$file" ] || [ "$(cat -- "$file")" = "$3" ] || continue
  printf '%s' "$2" > "$file"
done`

/** The way to everyone's own folders. None of these can be listed, only passed through. */
export async function openWayToHomes(): Promise<void> {
  await letPeopleThrough(SERVER_HOME, (child) => child === PEOPLE_ROOT)
  for (const folder of [PEOPLE_ROOT, BOT_SKILLS, chatFilesRoot(''), nativeChatScratchRootFor('')]) {
    await mkdir(folder, { recursive: true, mode: 0o711 })
    await chmod(folder, 0o711)
  }
  for (const folder of Object.values(GIVEN_FILES)) {
    await mkdir(folder, { recursive: true })
    await runAccountCommand(SETFACL, [
      '--set',
      'u::rwx,g::---,o::--x,d:u::rwx,d:g::---,d:o::r-x',
      '--',
      folder
    ])
  }
  // Pastes into terminals are for right now; elsewhere the system empties their folder.
  await runAccountCommand('/usr/bin/find', [
    GIVEN_FILES.pastes,
    '-mindepth',
    '1',
    '-mtime',
    '+7',
    '-delete'
  ])
}

/** Makes the person's folder. The server owns the outer one, which only that person can enter; what is
 *  in it is theirs, as ssh and others insist. Says whether there was none before. */
export async function preparePersonHome(
  uid: number,
  codexAccounts: readonly string[] = []
): Promise<{ isNew: boolean }> {
  const folder = personFolder(uid)
  const made = await mkdir(folder, { recursive: true, mode: 0o700 })
  await runAccountCommand(SETFACL, [
    '--set',
    `u::rwx,u:${uid}:rwx,g::---,o::---,m::rwx`,
    '--',
    folder
  ])
  if (isProjectAccount(uid)) {
    await openSignInsTo(uid)
  }
  await asPerson(uid, SET_UP_HOME, [
    personHome(uid),
    personTmp(uid),
    PEOPLE_TOOLS,
    SHARED_SIGN_INS,
    isProjectAccount(uid) ? 'project' : ''
  ])
  if (isProjectAccount(uid) && uid !== QUESTIONS_ACCOUNT) {
    const notes = isBots(uid) ? BOT_NOTES : PROJECT_NOTES
    await asPerson(uid, WRITE_NOTES, [personHome(uid), notes, PROJECT_NOTES.trimEnd()])
  }
  await prepareCodexAccounts(uid, codexAccounts)
  return { isNew: made !== undefined }
}

// Settings and conversations are the person's usual ones; only the sign-in is the account's.
const SET_UP_CODEX_ACCOUNT = `set -eu
umask 077
mkdir -p "$1/.codex/sessions" "$1/.codex/archived_sessions" "$1/.codex/skills" "$1/.codex/prompts" "$2"
cd "$2"
for name in sessions archived_sessions skills prompts config.toml hooks.json history.jsonl AGENTS.md; do
  [ -e "$name" ] || [ -L "$name" ] || ln -s "$1/.codex/$name" "$name"
done
[ -L auth.json ] || ln -s "$3/auth.json" auth.json`

/** Lets a project's Codex use accounts added in Orca, and everyone's Codex Orca's hooks. */
export async function prepareCodexAccounts(uid: number, ids: readonly string[]): Promise<void> {
  const home = personHome(uid)
  const homes = [join(home, '.codex')]
  for (const id of isProjectAccount(uid) ? ids : []) {
    const signIn = sharedSignIn('codex', id)
    if (signIn) {
      const codexHome = personCodexHome(home, id)
      await asPerson(uid, SET_UP_CODEX_ACCOUNT, [home, codexHome, signIn])
      homes.push(codexHome)
    }
  }
  await trustCodexHooks(uid, homes)
}

/** Codex runs only hooks its config calls trusted, each named by the hook file's path. */
async function trustCodexHooks(uid: number, homes: readonly string[]): Promise<void> {
  const server = await readFile(join(SERVER_HOME, '.codex', 'config.toml'), 'utf8').catch(() => '')
  const path = join(personHome(uid), '.codex', 'config.toml')
  const own = await asPerson(uid, 'cat -- "$1"', [path])
  const next = withCodexHookTrust(own, server, SERVER_HOME, homes)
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
