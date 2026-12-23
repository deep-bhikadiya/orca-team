// Orca Team: something may start in a project's folder the moment it is made, such as an agent in a new
// worktree. It waits here until the folder is open to its people.
import { realpath } from 'node:fs/promises'
import { folderAccountOf, readFolderAccounts } from '@orca/process-host/folder-accounts'
import { areTeamAccountsEnabled } from './account-launch'
import { chatProjectAccount } from './project-chats'

let makeReady: ((folder: string, account?: number) => Promise<void>) | null = null

export function setReadyFolder(next: typeof makeReady): void {
  makeReady = next
}

/** `account` is the project's, for what will run under it: nothing does while that one is being cleared. */
export async function readyTeamFolder(folder: string | undefined, account?: number): Promise<void> {
  if (makeReady && folder) {
    await makeReady(folder, account)
  }
}

/** Whether the folder is really `account`'s: a project's programs can put a link to another one in its place. */
export async function leadsToAccount(folder: string, account: number): Promise<boolean> {
  const accounts = readFolderAccounts()
  const real = accounts && (await realpath(folder).catch(() => null))
  // Nothing starts in a folder that isn't there, and whoever starts it says so.
  return !real || folderAccountOf(real, accounts)?.account === account
}

/** For work the server does itself in a chat's folder, where it could follow such a link anywhere. */
export async function isInChatsProject(sessionId: string, folder: string): Promise<boolean> {
  if (!areTeamAccountsEnabled()) {
    return true
  }
  const account = await chatProjectAccount(sessionId).catch(() => null)
  return account !== null && leadsToAccount(folder, account)
}
