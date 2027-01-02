// Orca Team: a bot has what its person has. Each launch leaves out the projects and tools that the person lost since
// they set the bot up. The saved bot keeps them, for when the person gets them back.
import type { Bot } from '#shared/bot-types'
import type { Project, ProjectHostSetup } from '#shared/project/project-types'
import { botHomesMoved } from '../accounts/bot-homes-move'
import { activeTeamDirectory, loadedTeamDirectory } from '../authz/team-directory'
import { personOfBot } from './team-bot-people'

export type HomeOf = Partial<Pick<Bot, 'folderWorkspaceId'>>
type Reaches = Partial<Pick<Bot, 'projectId' | 'skillProjects' | 'projectSecretGrants'>>
type Projects = {
  getProjects?: () => readonly Project[]
  getProjectHostSetups?: () => readonly ProjectHostSetup[]
}

/** A launch can come before the team is loaded, and nobody knows then what the bot's person has, or before the bot's
 *  home is where its account can open it. */
export async function teamBotsKnown(): Promise<void> {
  await loadedTeamDirectory()
  await botHomesMoved()
}

/** What a member's bot may use; null for a bot without limits: an admin's, the owner's, or one without a team. One whose
 *  person isn't known gets nothing. */
function projectsOfMembersBot({ folderWorkspaceId }: HomeOf): ReadonlySet<string> | null {
  const directory = activeTeamDirectory()
  if (!directory) {
    return null
  }
  const person = folderWorkspaceId ? personOfBot({ folderWorkspaceId }) : undefined
  if (!person) {
    return new Set()
  }
  return person.role === 'member' ? directory.projectsOf(person.id) : null
}

/** A Project can hold several repositories, and a bot bound to it reads all of them. */
export function hasWholeProject(
  projectId: string,
  has: (repo: string) => boolean,
  projects: Projects | undefined
): boolean {
  const project = projects?.getProjects?.().find(({ id }) => id === projectId)
  const repos = [
    ...(project?.sourceRepoIds ?? []),
    ...(project?.members ?? []).flatMap(({ repoId }) => repoId ?? []),
    ...(projects?.getProjectHostSetups?.() ?? [])
      .filter((setup) => setup.projectId === projectId)
      .map(({ repoId }) => repoId)
  ]
  return repos.length > 0 && repos.every(has)
}

/** The bot as it may start now. */
export function botAtLaunch<T extends HomeOf & Reaches>(bot: T, projects: Projects | undefined): T {
  const has = projectsOfMembersBot(bot)
  if (!has) {
    return bot
  }
  const lost = bot.projectId && !hasWholeProject(bot.projectId, (repo) => has.has(repo), projects)
  const skills = bot.skillProjects?.filter((repo) => has.has(repo))
  return lost || skills?.length !== bot.skillProjects?.length
    ? {
        ...bot,
        skillProjects: skills,
        ...(lost ? { projectId: undefined, projectSecretGrants: undefined } : {})
      }
    : bot
}

export const isMembersBot = (bot: HomeOf): boolean => projectsOfMembersBot(bot) !== null

/** What of the saved bot its launches leave out now, as one comparable value. */
export function leftOutAtLaunch(bot: HomeOf & Reaches, projects: Projects | undefined): string {
  const { projectId, skillProjects } = botAtLaunch(bot, projects)
  return JSON.stringify([
    isMembersBot(bot),
    bot.projectId !== projectId && bot.projectId,
    bot.skillProjects?.filter((repo) => !skillProjects?.includes(repo)) ?? []
  ])
}
