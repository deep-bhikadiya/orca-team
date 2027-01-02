// Orca Team: where chats keep files and the ones people hand them. Apart from account-launch.ts, because the desktop app's
// workers need this and have a size limit that the code for starting programs doesn't fit in.
import { join } from 'node:path'

const TEAM_ACCOUNTS_ENV = 'ORCA_TEAM_ACCOUNTS'
/** On the server's own home volume: hard links between the two work, and one backup holds both. */
export const PEOPLE_ROOT = '/home/orca/people'
export const PEOPLE_CHATS = join(PEOPLE_ROOT, '.chats')
/** The homes of bots and of groups of bots. */
export const BOT_HOMES = '/home/orca/orca/bots'

export function areTeamAccountsEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return process.platform === 'linux' && env[TEAM_ACCOUNTS_ENV] === '1'
}

/** Where chats keep their scratch folders: people's agents can't reach the server's own data. */
export function chatFilesRoot(stateDirectory: string): string {
  return areTeamAccountsEnabled() ? PEOPLE_CHATS : stateDirectory
}

/** Folders for files that people hand to agents. Nobody can list them, and what is in them has a random
 *  name, so only whoever is told a file's name can open it. */
export const GIVEN_FILES = {
  attachments: join(PEOPLE_CHATS, 'agent-session-attachments'),
  drafts: join(PEOPLE_CHATS, 'drafts'),
  pastes: join(PEOPLE_CHATS, 'pastes'),
  handoffs: join(PEOPLE_CHATS, 'handoffs'),
  launches: join(PEOPLE_CHATS, 'launches')
}

/** Where such files go, and the modes for ones that are otherwise private to the server. */
export function givenFiles(kind: keyof typeof GIVEN_FILES, own: string): GivenFiles {
  return areTeamAccountsEnabled()
    ? { folder: GIVEN_FILES[kind], fileMode: 0o644, folderMode: 0o711 }
    : { folder: own, fileMode: 0o600, folderMode: 0o700 }
}

type GivenFiles = { folder: string; fileMode: number; folderMode: number }
