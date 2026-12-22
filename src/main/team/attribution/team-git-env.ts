// Orca Team: Git that Orca itself runs for a signed-in person (new project, commit, clone, push) uses
// their name, email and GitHub account, never the server account's.
import { getActiveRpcCaller } from '../../runtime/rpc/callers/active-call'
import { classifyGitCommand } from '../../../shared/git/commands/git-command-classification'
import { teamPersonEnv, teamPersonForCaller } from './team-attribution'
import { activeTeamDirectory } from '../authz/team-directory'
import { readyWorktreePlace } from '../accounts/worktree-place'

export function withTeamGitEnv<T extends { env?: NodeJS.ProcessEnv; cwd?: string }>(
  args: string[],
  options: T
): T {
  readyWorktreePlace(args, options.cwd)
  const directory = activeTeamDirectory()
  const caller = getActiveRpcCaller()
  // Background work and this host's CLI keep the server's own setup: they name no signed-in person.
  if (!directory || caller?.kind !== 'paired-device' || classifyGitCommand(args) === 'read') {
    return options
  }
  const person = teamPersonForCaller(directory, caller)
  return person
    ? { ...options, env: { ...(options.env ?? process.env), ...teamPersonEnv(person) } }
    : options
}
