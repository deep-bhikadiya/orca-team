// Orca Team: Git that Orca itself runs for a signed-in person (new project, commit, clone, push) uses
// their name, email and GitHub account, never the server account's.
import { underFolderAccount } from '@orca/process-host/folder-accounts'
import { getActiveRpcCaller } from '../../runtime/rpc/callers/active-call'
import {
  classifyGitCommand,
  findGitSubcommandIndex
} from '../../../shared/git/commands/git-command-classification'
import {
  botActing,
  teamAttributionEnv,
  teamPersonEnv,
  teamPersonForCaller
} from './team-attribution'
import { areTeamAccountsEnabled } from '../accounts/account-launch'
import { chatAround } from '../accounts/own-chats'
import { activeTeamDirectory } from '../authz/team-directory'
import { oneTimeGitEnv, projectOfAccount } from '../github/go-between-config'

type GitOptions = {
  cwd?: string
  env?: NodeJS.ProcessEnv
  beforeStart?: () => Promise<boolean>
}

/** Call `endTeamGit` once the command's programs are gone. */
export function withTeamGitEnv<T extends GitOptions>(
  args: string[],
  options: T
): { options: T; endTeamGit: () => void } {
  const unchanged = { options, endTeamGit: () => {} }
  const directory = activeTeamDirectory()
  const caller = getActiveRpcCaller()
  // Background work and this host's CLI, unless it is a bot's, keep the server's own setup: they name no signed-in person.
  if (
    !directory ||
    (caller?.kind !== 'paired-device' && !botActing()) ||
    classifyGitCommand(args) === 'read'
  ) {
    return unchanged
  }
  const person = teamPersonForCaller(directory, caller)
  if (!person) {
    return unchanged
  }
  const inherited = options.env ?? process.env
  const account = projectAccountFor(args, options.cwd)
  if (account === null) {
    return {
      ...unchanged,
      options: { ...options, env: { ...inherited, ...teamPersonEnv(person) } }
    }
  }
  // Everyone in the project can read what this Git gets, so it never gets the person's token.
  const project = chatAround(options.cwd ?? '') ?? projectOfAccount(account)
  if (!project && !Number.isNaN(account) && classifyGitCommand(args) === 'network') {
    return { ...unchanged, options: { ...options, beforeStart: notReady } }
  }
  const mayPush = args[findGitSubcommandIndex(args)] === 'push'
  const { env, end } = project
    ? oneTimeGitEnv({ project, userId: person.id, mayPush }, inherited)
    : { env: {}, end: () => {} }
  return {
    options: { ...options, env: { ...inherited, ...teamAttributionEnv(person), ...env } },
    endTeamGit: end
  }
}

/** Else Git would ask GitHub as nobody, and blame the person's sign-in for it. */
async function notReady(): Promise<boolean> {
  throw new Error('The server is still starting. Try again in a moment.')
}

/** The project's account that Git will run under, NaN for one that will not start, null for the server's. */
function projectAccountFor(args: string[], cwd: string | undefined): number | null {
  if (!areTeamAccountsEnabled()) {
    return null
  }
  try {
    const started = underFolderAccount({ program: 'git', args, cwd, env: {} })
    return started.program === 'git' ? null : Number(started.args?.[0])
  } catch {
    return Number.NaN
  }
}
