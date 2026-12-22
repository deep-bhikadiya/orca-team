// Orca Team: agents that Orca runs itself, without a terminal: chats, and one-off questions to an agent.
import { ORCA_STRUCTURED_SESSION_ENV } from '../../../shared/agent-launch/environment/structured-session-marker'
import {
  resolveProviderChildEnv,
  type ProviderProcessLaunch
} from '../../provider-process/provider-process-launch'
import { currentTeamPerson, teamPersonEnv } from '../attribution/team-attribution'
import { activeTeamDirectory } from '../authz/team-directory'
import { TEAM_ACCOUNT_ENV, areTeamAccountsEnabled, personLaunch } from './account-launch'

/** The launch as the person it is for. Only what the server asks for itself, such as which models an
 *  agent offers, keeps the server's account; a chat never does. */
export function providerLaunchAsPerson(
  launch: ProviderProcessLaunch,
  baseEnv: NodeJS.ProcessEnv
): ProviderProcessLaunch {
  if (!areTeamAccountsEnabled()) {
    return launch
  }
  const env: Record<string, string> = {}
  for (const [key, value] of Object.entries(resolveProviderChildEnv(launch, baseEnv))) {
    if (value !== undefined) {
      env[key] = value
    }
  }
  if (!env[TEAM_ACCOUNT_ENV] && !env[ORCA_STRUCTURED_SESSION_ENV]) {
    const directory = activeTeamDirectory()
    const person = directory && currentTeamPerson(directory)
    if (!person) {
      return launch
    }
    Object.assign(env, teamPersonEnv(person))
  }
  const own = personLaunch(
    { file: launch.command, args: launch.args, env },
    process.env.ORCA_USER_DATA_PATH ?? ''
  )
  return {
    command: own.file,
    args: own.args,
    cwd: launch.cwd,
    env: own.env,
    envToDelete: Object.keys(baseEnv).filter((key) => !(key in own.env))
  }
}
