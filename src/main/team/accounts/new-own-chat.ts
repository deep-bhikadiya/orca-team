// Orca Team: readies the place for a new chat without a project.
import { chmod, lstat, mkdir } from 'node:fs/promises'
import { dirname } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { currentTeamPerson } from '../attribution/team-attribution'
import { activeTeamDirectory } from '../authz/team-directory'
import { areTeamAccountsEnabled } from './account-launch'
import { ownChatsFolder } from './own-chats'
import { readyTeamFolder } from './ready-folder'

const WAIT_MS = 5000

/** The folder for the chats of whoever starts one; undefined while accounts are off. */
export async function readyOwnChats(): Promise<string | undefined> {
  if (!areTeamAccountsEnabled()) {
    return undefined
  }
  const directory = activeTeamDirectory()
  const person = directory && currentTeamPerson(directory)
  if (!person) {
    throw new Error('Only a signed-in person can start a chat without a project on this server.')
  }
  const folder = ownChatsFolder(person.id)
  await mkdir(dirname(dirname(folder)), { recursive: true, mode: 0o711 })
  for (const path of [dirname(folder), folder]) {
    await mkdir(path, { mode: 0o700 }).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'EEXIST') {
        throw error
      }
    })
    const found = await lstat(path)
    if (!found.isDirectory() || found.uid !== process.getuid?.()) {
      throw new Error(`${path} is not the server's own folder, so no chat can start in it.`)
    }
  }
  // Open to whoever gets into the one around it, and sticky: no agent can put a link where a chat's folder is.
  await chmod(folder, 0o1777)
  return folder
}

/** Orca names a chat in its folder right away. A server that is still starting isn't waited for: the chat's
 *  agent waits again, and says what is wrong. */
export async function openOwnChat(folder: string): Promise<void> {
  await Promise.race([
    readyTeamFolder(folder).catch(() => {}),
    wait(WAIT_MS, undefined, { ref: false })
  ])
}
