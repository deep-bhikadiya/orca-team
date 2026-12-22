// Orca Team: the folder a chat's agent and the server both write to.
import { mkdir } from 'node:fs/promises'
import { nativeChatScratchFolderFor } from '../../native-chat/conversation-files/native-chat-scratch-folder'
import { SETFACL, runAccountCommand } from './account-commands'
import { TEAM_ACCOUNT_ENV, areTeamAccountsEnabled } from './account-launch'

/** Opens the chat's scratch folder to the person whose agent it is, and to nobody else. */
export async function openChatFolder(
  sessionId: string,
  env: Record<string, string>
): Promise<void> {
  const uid = env[TEAM_ACCOUNT_ENV]
  if (!areTeamAccountsEnabled() || !uid) {
    return
  }
  const folder = nativeChatScratchFolderFor('', sessionId)
  await mkdir(folder, { recursive: true, mode: 0o700 })
  const both = ['', 'd:'].flatMap((kind) => [
    `${kind}u::rwx`,
    `${kind}u:${process.getuid?.()}:rwx`,
    `${kind}u:${uid}:rwx`,
    `${kind}g::---`,
    `${kind}o::---`,
    `${kind}m::rwx`
  ])
  await runAccountCommand(SETFACL, ['--set', both.join(','), '--', folder])
}
