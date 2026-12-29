// Orca Team: starts what lets projects use GitHub without holding anyone's token. Only where projects have
// accounts of their own, by which the go-between tells them apart.
import { join } from 'node:path'
import { getStructuredAgentSessionHost } from '../../native-chat/agent-session-wire/host/structured-agent-session-registry'
import { SETFACL, runAccountCommand } from '../accounts/account-commands'
import { PEOPLE_ROOT } from '../accounts/account-launch'
import type { TeamAccounts } from '../accounts/team-accounts'
import type { TeamProjectFolder } from '../accounts/team-folder-plan'
import type { TeamDirectory } from '../authz/team-directory'
import { projectOfChat } from '../authz/team-named-projects'
import type { TeamStoreRemote } from '../store/team-store-ops'
import { chatWriter } from './chat-writer'
import { accountOfConnection } from './connection-account'
import { askGithub } from './github-repository'
import { createGhDoor } from './gh-door'
import { startGoBetween, type GithubChange } from './go-between'
import { gitCallerOf } from './go-between-callers'
import { setGitDoor } from './go-between-config'
import { readProjectRemotes } from './project-remotes'
import { ProjectRepositories } from './project-repositories'
import { serverGithubToken } from './server-github-token'
import type { TeamGithubAccounts } from './team-github-accounts'

export function startProjectGithub(deps: {
  store: TeamStoreRemote
  directory: TeamDirectory
  github: TeamGithubAccounts
  accounts: TeamAccounts
  projectFolders: () => Promise<TeamProjectFolder[]>
}): ProjectRepositories {
  const { store, directory, github, accounts } = deps
  const tokenOf = async (userId: string): Promise<string | undefined> =>
    github.tokenFor(userId)?.token ??
    // Nobody else ever gets the server's own sign-in.
    (directory.user(userId)?.role === 'owner' ? serverGithubToken() : undefined)
  const repositories = new ProjectRepositories({
    store,
    directory,
    tokenOf,
    ask: askGithub,
    foundRemotes: async (project) => {
      const folders = await deps.projectFolders()
      const own = folders.find((folder) => folder.project === project && folder.own)
      return own ? readProjectRemotes(own.path) : []
    }
  })
  // Both are loaded before Git is sent here, so that it never gets settings without them.
  const loaded = Promise.all([
    repositories
      .load()
      .catch((error: unknown) => console.warn('[team] could not load linked repositories:', error)),
    accounts
      .loadProjectAccounts()
      .catch((error: unknown) => console.warn('[team] could not load project accounts:', error))
  ])
  const shared = {
    tokenOf,
    linkFor: (
      project: string,
      name: string,
      account: { userId: string; token: string } | undefined
    ) => repositories.linkFor(project, name, account),
    callerOf: (id: string) =>
      gitCallerOf(id, {
        directory,
        projectOfChat,
        accountOfProject: (project) => accounts.accountOfProject(project),
        isAgentRunning: (sessionId) =>
          getStructuredAgentSessionHost()?.reads.agentRunning(sessionId) === true,
        writerOf: chatWriter
      }),
    noteChange: (change: GithubChange) => recordChange(store, change)
  }
  const gh = createGhDoor({
    ...shared,
    linkOf: async (project, repoId) =>
      (await repositories.linkedTo(project)).find((link) => link.repoId === repoId)
  })
  startGoBetween({ ...shared, accountOfConnection }).then(
    async ({ port }) => {
      await loaded
      setGitDoor({
        port,
        projectOf: (account) => accounts.projectOfAccount(account),
        addressStarts: (project) => repositories.addressStarts(project),
        root: join(PEOPLE_ROOT, '.github'),
        letRead: async (folder, account) => {
          await runAccountCommand(SETFACL, [
            '--set',
            `u::rwx,u:${account}:r-x,g::---,o::---,m::r-x`,
            '--',
            folder
          ])
        },
        openGh: (account, path) => gh.open(account, path),
        user: (userId) => directory.user(userId),
        writerOf: chatWriter
      })
    },
    (error: unknown) => console.warn('[team] projects can not reach GitHub:', error)
  )
  return repositories
}

function recordChange(store: TeamStoreRemote, change: GithubChange): void {
  const { userId, project, repository, chat, what } = change
  store
    .appendAudit({
      actorUserId: userId,
      action: what === 'push' ? 'project.github.pushed' : 'project.github.changed',
      targetType: 'user',
      targetId: userId,
      detail: { projectId: project, repository, chat, what }
    })
    .catch((error: unknown) => console.warn('[team] could not record a change on GitHub:', error))
}
