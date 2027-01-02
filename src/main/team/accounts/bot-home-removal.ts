// Orca Team: with separate accounts, a bot's home holds files of the bot's account and of whoever worked in it. The
// server alone can't remove what they made private, so each account removes its own first.
import { folderAccountOf, readFolderAccounts } from '@orca/process-host/folder-accounts'
import { SETFACL, runAccountCommand, type AccountCommand } from './account-commands'
import { ORCA_AS } from './account-launch'
import { stopAccount } from './ended-access'

/** The folder of a bot that is gone is being closed to everyone at the same time. */
const TRIES = 3

/** Never follows a link, and goes no further than the account that runs it could go anyway. */
const REMOVE_OWN = `find "$1" -xdev -mindepth 1 -user "$(id -u)" -type d -exec chmod u+rwx -- {} ';' 2>/dev/null
find "$1" -xdev -mindepth 1 -delete 2>/dev/null
:`

export async function removeBotHome(
  home: string,
  run: AccountCommand = runAccountCommand
): Promise<void> {
  const accounts = readFolderAccounts()
  const account = accounts && folderAccountOf(home, accounts)?.account
  if (account) {
    await stopAccount(account, run)
  }
  for (let tries = 1; ; tries++) {
    try {
      await run('/bin/rm', ['-rf', '--', home])
      return
    } catch (error) {
      const owners = await ownersIn(home, run)
      if (tries === TRIES || owners.length === 0) {
        throw error
      }
      for (const owner of owners) {
        await run(SETFACL, ['-m', `u:${owner}:rwx`, '--', home])
        await run(ORCA_AS, [String(owner), '--', '/bin/sh', '-c', REMOVE_OWN, 'sh', home])
      }
    }
  }
}

/** Whose the files that are left are, but for the server's own. */
async function ownersIn(home: string, run: AccountCommand): Promise<number[]> {
  const look = ['-c', 'find "$1" -mindepth 1 -printf "%U\\n" 2>/dev/null || :', 'sh', home]
  const found = await run('/bin/sh', look)
  return [...new Set(found.split('\n').filter(Boolean).map(Number))].filter(
    (owner) => owner !== process.getuid?.()
  )
}

/** `at` names it by an open folder of this process, see files-in-folders.ts. */
export async function removeInside(at: string): Promise<void> {
  const named = at.replace('/self/', `/${process.pid}/`)
  await runAccountCommand('/bin/rm', ['-rf', '--', named])
}
