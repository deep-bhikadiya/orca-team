// Orca Team: a bot belongs to the person who made it and acts as them, whoever writes to it. Without team mode, nothing
// here finds anyone, and bots work as they do in Orca itself.
import type { Bot } from '#shared/bot-types'
import type { RpcCallerScope } from '../../runtime/rpc/callers/rpc-caller-scope'
import { activeTeamDirectory, type TeamDirectoryUser } from '../authz/team-directory'

type HomeOf = Pick<Bot, 'folderWorkspaceId'>

/** A bot's home is a project of its own: its chats, files, tabs and notices are all in there. */
export const botHomeProject = ({ folderWorkspaceId }: HomeOf): string =>
  `folder:${folderWorkspaceId}`

export function personOfBot(bot: HomeOf): TeamDirectoryUser | undefined {
  return activeTeamDirectory()?.botPerson(botHomeProject(bot))
}

/** Whether a bot stands still because its person was suspended or removed. It stays as they left it, so that it goes
 *  on if they come back. */
export function isBotStopped(bot: HomeOf): boolean {
  const person = personOfBot(bot)
  return person !== undefined && person.status !== 'active'
}

/** The bots as they may work now. Never saved: that would lose whether the person had paused a bot themselves. */
export function botsAtWork(bots: Bot[]): Bot[] {
  return activeTeamDirectory()
    ? bots.map((bot) => (!bot.paused && isBotStopped(bot) ? { ...bot, paused: true } : bot))
    : bots
}

/** The person a call is made by or for; the server's owner for its own windows and terminals. */
export function viewerOf(scope: RpcCallerScope | undefined): string | undefined {
  const directory = activeTeamDirectory()
  if (!directory || scope?.kind === 'bot-share') {
    return undefined
  }
  const isDevice = scope?.kind === 'runtime-paired' || scope?.kind === 'mobile'
  const principal = isDevice ? directory.principalFor(scope.teamDeviceIds ?? []) : undefined
  if (principal && principal.kind !== 'owner-pairing') {
    return principal.kind === 'member' ? principal.userId : undefined
  }
  const botHome = scope?.kind === 'owner' ? scope.teamBotHome : undefined
  return (directory.botPerson(botHome) ?? directory.owner())?.id
}

export const BOT_STOPPED =
  "This bot has stopped, because its person can't use this server any more."
