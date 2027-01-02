// Orca Team: who hears that a bot finished or asks something, and for whom that counts as read. The owner and admins
// can open everyone's bots, and would be rung for all of them.
import type { Bot } from '#shared/bot-types'
import type { MobileNotificationEvent } from '#shared/notifications/mobile-notification-events'
import type { RpcCallerScope } from '../../runtime/rpc/callers/rpc-caller-scope'
import { activeTeamDirectory } from '../authz/team-directory'
import { projectOfChat } from '../authz/team-named-projects'
import { projectOfWorktree } from '../authz/team-project-ids'
import { botHomeProject, viewerOf } from './team-bot-people'

/** What happens in a bot's home is news for the bot's own person alone; anything else isn't decided here. */
function isNewsFor(project: string | undefined, scope: RpcCallerScope | undefined): boolean {
  const person = activeTeamDirectory()?.botPerson(project)
  return !person || person.id === viewerOf(scope)
}

export const isNoticeFor = (
  event: MobileNotificationEvent,
  scope: RpcCallerScope | undefined
): boolean =>
  // One that takes a notice back says nothing new.
  event.type !== 'notification' || isNewsFor(projectOfWorktree(event.worktreeId), scope)

export const isChatNewsFor = (sessionId: string, scope: RpcCallerScope | undefined): boolean =>
  isNewsFor(projectOfChat(sessionId), scope)

/** Whether what this person looks at counts as seen: a bot's marks are kept once, for its own person. Somebody outside the
 *  team whom the bot is shared with has marks of their own. */
export const isBotReadBy = (
  bot: Pick<Bot, 'folderWorkspaceId'> | undefined,
  scope: RpcCallerScope | undefined
): boolean => !bot || scope?.kind === 'bot-share' || isNewsFor(botHomeProject(bot), scope)
