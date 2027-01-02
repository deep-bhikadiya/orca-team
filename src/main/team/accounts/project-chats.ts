// Orca Team: with accounts on, a chat's agent runs under its project's account, whoever starts, wakes or
// writes in it. So it reaches that project only, and none of its people's own files.
import { setTimeout as wait } from 'node:timers/promises'
import { NO_TOKENS, TEAM_ACCOUNT_ENV } from './account-launch'
import { openChatFolder } from './chat-folder'
import { accountPackageStore } from './package-stores'
import { openChatDoor } from '../bots/team-chat-doors'

type ProjectChats = {
  /** Undefined for a chat outside every project. */
  projectOf: (sessionId: string) => string | undefined
  /** Undefined while the project's home or folder is not ready, 'closed' when its folder never opens. */
  accountFor: (project: string) => Promise<number | 'closed' | undefined>
  /** How its Git and gh reach GitHub without anyone's token. */
  githubEnv: (sessionId: string, account: number) => Promise<Record<string, string>>
}

const CLOSED =
  "This chat has no folder of its own, so it can't run on this server. Start a new one, in a project or without one."
const GITHUB_WAIT_MS = 500
const GITHUB_TRIES = 20

let chats: ProjectChats | null = null

export function setProjectChats(next: ProjectChats | null): void {
  chats = next
}

/** The account a chat runs under. Refuses instead of ever falling back to a person's or the server's. */
export async function chatProjectAccount(sessionId: string): Promise<number> {
  const project = chats?.projectOf(sessionId)
  const account = project === undefined ? 'closed' : await chats?.accountFor(project)
  if (account === 'closed') {
    throw new Error(CLOSED)
  }
  if (account === undefined) {
    throw new Error("This project's folder is not open yet. Try again in a moment.")
  }
  return account
}

export async function projectChatEnv(sessionId: string): Promise<Record<string, string>> {
  const account = await chatProjectAccount(sessionId)
  const env = {
    ...accountPackageStore(account),
    ...NO_TOKENS,
    GIT_TERMINAL_PROMPT: '0',
    ...(await githubEnv(sessionId, account)),
    [TEAM_ACCOUNT_ENV]: String(account)
  }
  await openChatDoor(sessionId, account)
  await openChatFolder(sessionId, env)
  return env
}

/** Chats that go on by themselves after a restart can start before GitHub's go-between is up. */
async function githubEnv(sessionId: string, account: number): Promise<Record<string, string>> {
  for (let tries = 1; ; tries += 1) {
    try {
      return (await chats?.githubEnv(sessionId, account)) ?? {}
    } catch (error) {
      if (tries === GITHUB_TRIES) {
        throw error
      }
      await wait(GITHUB_WAIT_MS)
    }
  }
}
