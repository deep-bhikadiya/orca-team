// Orca Team: Orca trusts a project's folder before it starts an agent there, so the agent doesn't ask. An
// agent under someone's own account reads that from their home, which only they can open.
import { realpath } from 'node:fs/promises'
import { join } from 'node:path'
import { runKeyedSerializedOperation } from '../../../shared/concurrency/keyed-serialized-operations'
import { isTooBroadToPreTrust } from '../../../shared/agent-launch/permissions/workspace-pretrust-scope'
import { resolveClaudeGitTrustRoot } from '../../claude/configuration/claude-git-trust-root'
import { upsertProjectTrustContent } from '../../codex/trust/toml/config-toml-project-trust'
import { runAccountCommand } from './account-commands'
import {
  ORCA_AS,
  PROJECT_ROOTS,
  PROJECT_SHELVES,
  SERVER_HOME,
  TEAM_ACCOUNT_ENV,
  areTeamAccountsEnabled,
  personHome,
  personLaunch
} from './account-launch'

// Claude takes the same lock on its settings, which it changes while it runs.
const TRUST_FOR_CLAUDE = `set -eu
umask 077
file=$1; shift
tries=0
until mkdir "$file.lock" 2>/dev/null; do
  tries=$((tries + 1)); [ "$tries" -lt 10 ] || { echo "the settings are in use" >&2; exit 1; }
  sleep 0.1
done
trap 'rm -f "$file.orca-new"; rmdir "$file.lock"' EXIT
[ -s "$file" ] || printf '{"hasCompletedOnboarding":true}' > "$file"
jq 'reduce $ARGS.positional[] as $folder (.; .projects[$folder].hasTrustDialogAccepted = true)' \\
  "$file" --args "$@" > "$file.orca-new"
cmp -s "$file" "$file.orca-new" || cat "$file.orca-new" > "$file"`

const writing = new Map<string, Promise<void>>()

/** Trusts the folder for the account in `env`. False when there is none, and the server's own is meant. */
export async function trustFolderAsPerson(
  agent: string,
  folder: string,
  env: Record<string, string | undefined> | undefined
): Promise<boolean> {
  const uid = env?.[TEAM_ACCOUNT_ENV]
  if (!uid || !areTeamAccountsEnabled()) {
    return false
  }
  if (agent !== 'claude' && agent !== 'codex') {
    return true
  }
  try {
    const folders = await foldersToTrust(folder, uid)
    if (folders.length > 0) {
      const homes = agentHomes(env, uid)
      await runKeyedSerializedOperation(writing, uid, () =>
        agent === 'claude'
          ? asPerson(uid, TRUST_FOR_CLAUDE, [homes.claudeSettings, ...folders]).then(
              () => undefined
            )
          : trustForCodex(uid, join(homes.codex, 'config.toml'), folders)
      )
    }
  } catch (error) {
    console.warn(`[team] ${agent} will ask account ${uid} whether to trust ${folder}`, error)
  }
  return true
}

/** The folder and its repository's main one. Trust reaches everything inside, so none that holds more than
 *  one project counts. */
async function foldersToTrust(folder: string, uid: string): Promise<string[]> {
  const root = await resolveClaudeGitTrustRoot(folder)
  const found = [folder, await realpath(folder), ...(root ? [root] : [])]
  const shared = [SERVER_HOME, personHome(uid), ...PROJECT_ROOTS, ...PROJECT_SHELVES]
  return [...new Set(found)].filter((path) => !isTooBroadToPreTrust(path, shared))
}

/** Where the person's agent looks, once its environment is turned into theirs. */
function agentHomes(
  env: Record<string, string | undefined>,
  uid: string
): { claudeSettings: string; codex: string } {
  const set: Record<string, string> = {}
  for (const key of [TEAM_ACCOUNT_ENV, 'CLAUDE_CONFIG_DIR', 'CODEX_HOME']) {
    const value = env[key]
    if (value) {
      set[key] = value
    }
  }
  const own = personLaunch(
    { file: '', args: [], env: set },
    process.env.ORCA_USER_DATA_PATH ?? ''
  ).env
  const home = personHome(uid)
  return {
    claudeSettings: join(own.CLAUDE_CONFIG_DIR ?? home, '.claude.json'),
    codex: own.CODEX_HOME ?? join(home, '.codex')
  }
}

async function trustForCodex(uid: string, file: string, folders: string[]): Promise<void> {
  const own = await asPerson(uid, 'cat -- "$1"', [file])
  const next = folders.reduce(
    (text, folder) =>
      upsertProjectTrustContent(text, folder, 'trusted', { alreadyCanonical: true }),
    own
  )
  if (next !== own) {
    // Written through, as an added account's file is a link to the person's usual one.
    await asPerson(
      uid,
      'umask 077; cat > "$1.new" && cat "$1.new" > "$1" && rm "$1.new"',
      [file],
      next
    )
  }
}

const asPerson = (uid: string, script: string, args: string[], input?: string): Promise<string> =>
  runAccountCommand(ORCA_AS, [uid, '--', '/bin/sh', '-c', script, 'sh', ...args], input)
