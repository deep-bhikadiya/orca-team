// Orca Team: records whose each bot is, as its home is made and for the bots from before that was recorded.
import { currentTeamPerson } from '../attribution/team-attribution'
import { activeTeamDirectory, type TeamDirectory } from '../authz/team-directory'
import type { TeamBotHome } from '../store/team-store-bot-homes'
import type { TeamStoreRemote } from '../store/team-store-ops'
import { botHomeProject } from './team-bot-people'

const RETRY_FIRST_MS = 1_000
const RETRY_LONGEST_MS = 60 * 60_000

let keep: ((home: TeamBotHome) => void) | null = null

/** Notes each home here at once and in the team's file, which may be full or busy for a while. */
export function recordBotHomes(
  directory: TeamDirectory,
  store: Pick<TeamStoreRemote, 'recordBotHome'>
): void {
  const save = (home: TeamBotHome, retryMs: number): void => {
    store.recordBotHome(home).catch((error: unknown) => {
      console.warn('[team] could not record whose a bot is:', error)
      setTimeout(() => save(home, Math.min(retryMs * 2, RETRY_LONGEST_MS)), retryMs).unref()
    })
  }
  keep = (home) => {
    directory.noteBotHome(home.projectId, home.userId)
    save(home, RETRY_FIRST_MS)
  }
}

/** Runs inside the call that makes a bot or a group, before its first turn: the person it runs for is the bot's. */
export function noteBotHomeMade(folderWorkspaceId: string): void {
  const directory = activeTeamDirectory()
  if (directory) {
    keep?.({
      projectId: botHomeProject({ folderWorkspaceId }),
      userId: currentTeamPerson(directory)?.id ?? null
    })
  }
}

/** Bots made before this was recorded, by whoever Orca noted as the maker of their folder. */
export function noteOlderBotHomes(
  directory: TeamDirectory,
  projects: readonly string[],
  makerOf: (project: string) => string | undefined
): void {
  for (const projectId of projects) {
    if (!directory.isBotHome(projectId)) {
      keep?.({ projectId, userId: makerOf(projectId) ?? null })
    }
  }
}
