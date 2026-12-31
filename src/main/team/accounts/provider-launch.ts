// Orca Team: agents that Orca runs itself, without a terminal: chats, and one-off questions to an agent.
import { folderAccountOf, readFolderAccounts } from '@orca/process-host/folder-accounts'
import { ORCA_STRUCTURED_SESSION_ENV } from '../../../shared/agent-launch/environment/structured-session-marker'
import { isPathInsideOrEqual } from '../../../shared/file-access/cross-platform-path'
import {
  resolveProviderChildEnv,
  type ProviderProcessLaunch
} from '../../provider-process/provider-process-launch'
import { currentTeamPerson } from '../attribution/team-attribution'
import { activeTeamDirectory } from '../authz/team-directory'
import { QUESTIONS_ACCOUNT, TEAM_ACCOUNT_ENV, personHome, personLaunch } from './account-launch'

/** The launch as the project whose folder it runs in. What a person asks outside every project has an account
 *  of its own. Only what the server asks for itself, such as which models an agent offers, keeps the server's
 *  account; a chat never does. */
export function providerLaunchForPerson(
  launch: ProviderProcessLaunch,
  baseEnv: NodeJS.ProcessEnv
): ProviderProcessLaunch {
  const env: Record<string, string> = {}
  for (const [key, value] of Object.entries(resolveProviderChildEnv(launch, baseEnv))) {
    if (value !== undefined) {
      env[key] = value
    }
  }
  if (!env[TEAM_ACCOUNT_ENV] && !env[ORCA_STRUCTURED_SESSION_ENV]) {
    const account = accountFor(launch.cwd)
    if (!account) {
      return launch
    }
    env[TEAM_ACCOUNT_ENV] = String(account)
  }
  const serverData = process.env.ORCA_USER_DATA_PATH ?? ''
  const own = personLaunch({ file: launch.command, args: launch.args, env }, serverData)
  // Checks of the MCP servers start in the server's own data, which is closed to everyone else.
  const isClosed =
    env[TEAM_ACCOUNT_ENV] === String(QUESTIONS_ACCOUNT) ||
    (serverData !== '' && launch.cwd !== undefined && isPathInsideOrEqual(serverData, launch.cwd))
  return {
    command: own.file,
    args: own.args,
    cwd: isClosed ? personHome(own.args[0] ?? '') : launch.cwd,
    env: own.env,
    envToDelete: Object.keys(baseEnv).filter((key) => !(key in own.env))
  }
}

function accountFor(cwd: string | undefined): number | undefined {
  const accounts = readFolderAccounts()
  const folder = cwd && accounts && folderAccountOf(cwd, accounts)
  if (folder) {
    return folder.account
  }
  const directory = activeTeamDirectory()
  return directory && currentTeamPerson(directory) ? QUESTIONS_ACCOUNT : undefined
}
