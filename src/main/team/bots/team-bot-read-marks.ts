// Orca Team: the owner and admins can open everyone's bots. What they look at there stays unread for the bot's person,
// and they get no mark for it, as nothing they do would clear it.
import type { RpcMethod, RpcStreamingMethod } from '../../runtime/rpc/core'
import { activeTeamDirectory } from '../authz/team-directory'
import { withAnswer } from '../authz/team-first-checks'
import { projectOfChat } from '../authz/team-named-projects'
import { projectOfWorktree } from '../authz/team-project-ids'
import { botHomeProject } from './team-bot-people'

type Row = Record<string, unknown>
const row = (value: unknown): Row =>
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: an object, read as optional fields.
  typeof value === 'object' && value !== null ? (value as Row) : {}
const withoutMark = (value: unknown): Row => {
  const { isUnread: _mark, ...rest } = row(value)
  return rest
}

/** In answers about workspaces, by the field that holds them; a bot's home is one. */
const WORKSPACES: Readonly<Record<string, (workspace: Row) => string>> = {
  folderWorkspaces: ({ id }) => `folder:${String(id)}`,
  folderWorkspace: ({ id }) => `folder:${String(id)}`,
  worktrees: ({ worktreeId, id }) => String(worktreeId ?? id),
  worktree: ({ worktreeId, id }) => String(worktreeId ?? id)
}

function allRead(answer: unknown, isOthers: (project: string | undefined) => boolean): unknown {
  const settle = (value: unknown, idOf: (workspace: Row) => string): unknown => {
    const { isUnread, unread } = row(value)
    return (isUnread || unread) && isOthers(projectOfWorktree(idOf(row(value))))
      ? {
          ...row(value),
          ...(isUnread ? { isUnread: false } : {}),
          ...(unread ? { unread: false } : {})
        }
      : value
  }
  const settled = Object.entries(WORKSPACES).flatMap(([field, idOf]) => {
    const value = row(answer)[field]
    if (value === undefined) {
      return []
    }
    return [
      [field, Array.isArray(value) ? value.map((one) => settle(one, idOf)) : settle(value, idOf)]
    ]
  })
  return settled.length > 0 ? { ...row(answer), ...Object.fromEntries(settled) } : answer
}

/** The call without the marks it would clear in somebody else's bot. */
export function withReadMarks<M extends RpcMethod | RpcStreamingMethod>(
  method: M,
  viewer: string | undefined
): M {
  // Somebody outside the team whom a bot is shared with has marks of their own.
  if (viewer === undefined) {
    return method
  }
  const isOthers = (project: string | undefined): boolean =>
    (activeTeamDirectory()?.botPerson(project)?.id ?? viewer) !== viewer
  switch (method.name) {
    case 'bots.chats.seen':
      return withAnswer(method, (run, params) => {
        const { sessionIds } = row(params)
        const chats = Array.isArray(sessionIds) ? sessionIds : []
        return run({ sessionIds: chats.filter((chat) => !isOthers(projectOfChat(chat))) })
      })
    case 'bots.upNext.seen':
      return withAnswer(method, async (run, params, { runtime }) => {
        const bot = runtime.parts.bots.records.list().find(({ id }) => id === row(params).botId)
        return bot && isOthers(botHomeProject(bot)) ? { seen: true } : run(params)
      })
    case 'agentSession.acknowledgeAttention':
      return withAnswer(method, async (run, params) =>
        isOthers(projectOfChat(String(row(params).sessionId)))
          ? { acknowledged: true }
          : run(params)
      )
    case 'folderWorkspace.update':
      return withAnswer(method, async (run, params) => {
        const { folderWorkspaceId, updates, ...rest } = row(params)
        const home = botHomeProject({ folderWorkspaceId: String(folderWorkspaceId) })
        return isOthers(home)
          ? allRead(
              await run({ ...rest, folderWorkspaceId, updates: withoutMark(updates) }),
              isOthers
            )
          : run(params)
      })
    case 'worktree.set':
      return withAnswer(method, async (run, params) => {
        const { worktree } = row(params)
        const home = typeof worktree === 'string' ? projectOfWorktree(worktree) : undefined
        return isOthers(home) ? allRead(await run(withoutMark(params)), isOthers) : run(params)
      })
    case 'worktree.ps':
    case 'worktree.list':
    case 'worktree.show':
    case 'folderWorkspace.list':
    case 'folderWorkspace.show':
      return withAnswer(method, async (run, params) => allRead(await run(params), isOthers))
    default:
      return method
  }
}
