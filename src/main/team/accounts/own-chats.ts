// Orca Team: with accounts on, a person's chats without a project are in one folder and run under one account,
// as those of a project that only they have. One account for each chat would use the numbers up.
import { dirname, join } from 'node:path'
import { isThreadWorkspaceId } from '#shared/folder-workspaces/thread-home'
import { isPathInsideOrEqual } from '#shared/file-access/cross-platform-path'
import { BOT_HOMES, CLOSED_SHELVES, NO_PROJECT_SHELF } from './account-launch'
import type { TeamProjectFolder } from './team-folder-plan'

const PREFIX = 'no-project:'

/** What a person's chats without a project count as, wherever a project is asked for. */
export const ownChatsOf = (userId: string): string => `${PREFIX}${userId}`
export const isOwnChats = (project: string): boolean => project.startsWith(PREFIX)

// Orca's apps know such a chat by the `threads` folder it is in.
const CHAT_FOLDER = new RegExp(`^${NO_PROJECT_SHELF}/([\\w-]+)/threads/([\\w-]+)$`)
export const ownChatsFolder = (userId: string): string => join(NO_PROJECT_SHELF, userId, 'threads')

/** Whose chat without a project has this folder; undefined for any other folder. */
function chatIn(folder: string): { userId: string; workspaceId: string } | undefined {
  const [, userId, workspaceId] = CHAT_FOLDER.exec(folder) ?? []
  return userId && workspaceId && isThreadWorkspaceId(workspaceId)
    ? { userId, workspaceId }
    : undefined
}

export const isOwnChat = (workspaceId: string, folder: string): boolean =>
  chatIn(folder)?.workspaceId === workspaceId

/** The project that `project`, which has this folder, shares its account with. */
export function sharedProject(project: string, folder: string | undefined): string {
  const chat = folder === undefined ? undefined : chatIn(folder)
  return chat && project === `folder:${chat.workspaceId}` ? ownChatsOf(chat.userId) : project
}

/** Whether a folder is where only the server makes them, and not the one it made for this project. An agent can
 *  make Git name any folder as a worktree, also one that nobody has yet. */
export const isMisplaced = ({ project, path, own }: TeamProjectFolder): boolean =>
  CLOSED_SHELVES.some((shelf) => isPathInsideOrEqual(shelf, path)) &&
  !(isOwnChats(project) && path === join(NO_PROJECT_SHELF, project.slice(PREFIX.length))) &&
  !(own && project.startsWith('folder:') && dirname(path) === BOT_HOMES)

/** The chat whose folder this is, or is in, as a project of its own. */
export function chatAround(folder: string): string | undefined {
  const chat = chatIn(folder)
  const above = dirname(folder)
  return chat ? `folder:${chat.workspaceId}` : above === folder ? undefined : chatAround(above)
}

/** Each person's chats without a project among these folders, as `folder:<id>`. */
export function chatsByPerson(folders: readonly TeamProjectFolder[]): Map<string, Set<string>> {
  const chats = new Map<string, Set<string>>()
  for (const { project, path } of folders) {
    const shared = sharedProject(project, path)
    if (shared !== project) {
      const userId = shared.slice(PREFIX.length)
      chats.set(userId, (chats.get(userId) ?? new Set()).add(project))
    }
  }
  return chats
}

/** The same folders with one for each person in place of those of their chats. */
export function withOwnChats(folders: readonly TeamProjectFolder[]): TeamProjectFolder[] {
  const shared = new Map<string, TeamProjectFolder>()
  const others: TeamProjectFolder[] = []
  for (const folder of folders) {
    const project = sharedProject(folder.project, folder.path)
    if (project === folder.project) {
      others.push(folder)
    } else {
      shared.set(project, { project, path: dirname(dirname(folder.path)), own: true })
    }
  }
  return [...others, ...shared.values()]
}
