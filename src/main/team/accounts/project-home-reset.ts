// Orca Team: a project's account keeps its home when somebody loses the project. Whatever they had its agents
// put there would go on working for them: settings, hooks, notes, tools. So the home is made anew, and only the
// chats' conversations move over, with the long outputs that Claude's name by their path.
import { randomUUID } from 'node:crypto'
import { rename } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { isENOENT } from '../../filesystem/local-file-io/filesystem-path-containment'
import { runAccountCommand, type AccountCommand } from './account-commands'
import { ORCA_AS, personFolder, personHome, personTmp } from './account-launch'
import { preparePersonHome } from './team-homes'
import { mirrorTranscripts, stopFollowing } from './transcript-mirror'

/** Runs as the account. Also finds what a reset that was cut off left behind. Moving a file keeps the server's
 *  own name for it. An old home with a conversation that could not be moved stays, and is printed. */
export const KEEP_CONVERSATIONS = `set -eu
umask 077
cd -- "$1"
for old in .old-*; do
  { [ -d "$old" ] && [ ! -L "$old" ]; } || continue
  chmod -R u+rwX -- "$old" 2>/dev/null || :
  kept=
  for tree in .claude/projects .codex/sessions; do
    { [ -d "$old/$tree" ] && [ ! -L "$old/$tree" ] && [ ! -L "$old/\${tree%/*}" ]; } || continue
    left=$(find "$old/$tree" -type f -user "$(id -u)" '(' -name '*.jsonl' -o -name '*.jsonl.zst' -o -path '*/tool-results/*' ')' -exec sh -c '
      for file do
        to="home/\${file#*/}"
        mkdir -p -- "\${to%/*}" && [ ! -e "$to" ] && [ ! -L "$to" ] && mv -- "$file" "$to" || echo "$file"
      done' sh {} + || :)
    kept="$kept$left"
  done
  if [ -n "$kept" ]; then
    echo "$old"
  else
    rm -rf -- "$old" 2>/dev/null || :
  fi
done`

export async function resetProjectHome(
  account: number,
  codexAccounts: readonly string[],
  run: AccountCommand = runAccountCommand
): Promise<void> {
  const folder = personFolder(account)
  stopFollowing(account)
  // The server can always rename them. Emptying them could fail on what somebody else owns in there.
  for (const path of [personHome(account), personTmp(account)]) {
    const old = join(folder, `.old-${randomUUID()}-${basename(path)}`)
    await rename(path, old).catch((error: unknown) => {
      if (!isENOENT(error)) {
        throw error
      }
    })
  }
  await preparePersonHome(account, codexAccounts)
  const args = [String(account), '--', '/bin/sh', '-c', KEEP_CONVERSATIONS, 'sh', folder]
  const left = (await run(ORCA_AS, args)).trim()
  if (left) {
    console.warn(`[team] not every conversation could be moved out of these in ${folder}: ${left}`)
  }
  await mirrorTranscripts(account)
}
