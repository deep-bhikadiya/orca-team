// Orca Team: starting Claude or Codex on an account that was added in Orca, as a person. Orca points the
// program at a folder in its own data; here it becomes the person's own folder with the shared sign-in.
import { join } from 'node:path'

export type AiTool = 'claude' | 'codex'

/** Where Orca keeps added accounts, inside its data folder. */
export const ADDED_ACCOUNTS: Record<AiTool, string> = {
  claude: 'claude-profiles',
  codex: 'codex-accounts'
}

// Spelled out: account-launch.ts imports this file.
const SHARED = '/home/orca/people/.sign-ins'
const ID = /^[A-Za-z0-9_-]+$/

export function sharedSignIn(tool: AiTool, id: string): string | null {
  return ID.test(id) ? join(SHARED, `${tool}-${id}`) : null
}

export function personCodexHome(home: string, id: string): string {
  return join(home, '.codex-accounts', id)
}

/** The account whose folder this is, if it is one of the added ones. */
function addedAccount(tool: AiTool, path: string | undefined, userDataPath: string): string | null {
  const root = `${join(userDataPath, ADDED_ACCOUNTS[tool])}/`
  const [id, last, ...rest] = path?.startsWith(root) ? path.slice(root.length).split('/') : []
  return id && ID.test(id) && last === 'home' && rest.length === 0 ? id : null
}

/** Changes the environment in place. */
export function applyAddedAccounts(
  env: Record<string, string>,
  home: string,
  userDataPath: string,
  /** Else a person, whose Codex keeps to their own sign-in. */
  isProject: boolean
): void {
  if (!userDataPath) {
    return
  }
  const claude = addedAccount('claude', env.CLAUDE_CONFIG_DIR, userDataPath)
  const signIn = claude && sharedSignIn('claude', claude)
  if (signIn) {
    env.CLAUDE_SECURESTORAGE_CONFIG_DIR = signIn
    delete env.CLAUDE_CONFIG_DIR
    // It would win over the account that was chosen.
    delete env.CLAUDE_CODE_OAUTH_TOKEN
  }
  // Both name folders of the server's own; without them the shell runs Claude with the settings here.
  delete env.ORCA_CLAUDE_INJECTED_CONFIG_DIR
  delete env.ORCA_CLAUDE_PROFILE_POINTER
  for (const key of ['CODEX_HOME', 'ORCA_CODEX_HOME']) {
    const codex = isProject ? addedAccount('codex', env[key], userDataPath) : null
    if (codex) {
      env[key] = personCodexHome(home, codex)
    } else if (env[key]?.startsWith(`${userDataPath}/`)) {
      // Orca's own copy of the shared sign-in's home.
      env[key] = join(home, '.codex')
    }
  }
}

/** Orca turns its own hooks off for chats by naming the hook file; the person's Codex has its own. */
export function withPersonHookFile(arg: string, home: string, userDataPath: string): string {
  const root = userDataPath ? `${join(userDataPath, ADDED_ACCOUNTS.codex)}/` : null
  const usual = arg.replaceAll('"/home/orca/.codex/hooks.json:', `"${home}/.codex/hooks.json:`)
  return root === null || !usual.includes(root)
    ? usual
    : usual.replace(/"([^"]+)\/hooks\.json:/g, (whole, codexHome: string) => {
        const id = addedAccount('codex', codexHome, userDataPath)
        return id ? `"${personCodexHome(home, id)}/hooks.json:` : whole
      })
}
