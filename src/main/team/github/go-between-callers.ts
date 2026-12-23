// Orca Team: whom a go-between id stands for right now: a chat with its last writer, or a Git command of
// Orca's with the person who asked for it.
import type { TeamDirectory } from '../authz/team-directory'
import type { GitCaller } from './go-between'
import { runningCommand } from './go-between-config'

type Known = {
  directory: Pick<TeamDirectory, 'user' | 'activeUserIdsFor'>
  accountOfProject: (project: string) => number | undefined
  projectOfChat: (sessionId: string) => string | undefined
  isAgentRunning: (sessionId: string) => boolean
  writerOf: (sessionId: string) => string | null
}

export function gitCallerOf(id: string, known: Known): GitCaller | undefined {
  const command = runningCommand(id)
  const project = command ? command.project : known.projectOfChat(id)
  const account = project === undefined ? undefined : known.accountOfProject(project)
  if (project === undefined || account === undefined) {
    return undefined
  }
  const isChat = command === undefined
  const userId = command ? command.userId : known.writerOf(id)
  const user = userId === null ? undefined : known.directory.user(userId)
  const caller = {
    project,
    account,
    isChat,
    mayPush: command?.mayPush ?? true,
    person: user ? { id: user.id, name: user.displayName } : null
  }
  if (isChat && !known.isAgentRunning(id)) {
    return { ...caller, refuse: "This chat's agent is not running." }
  }
  if (userId !== null && !known.directory.activeUserIdsFor(project).includes(userId)) {
    const next = isChat ? ' Someone who has it should write the next message.' : ''
    return {
      ...caller,
      refuse: `${user?.displayName ?? 'The person'} no longer has this project, so their GitHub account can't be used.${next}`
    }
  }
  return caller
}
