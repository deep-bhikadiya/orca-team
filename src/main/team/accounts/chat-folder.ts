// Orca Team: the folder a chat's agent and the server both write to.
import { mkdir } from 'node:fs/promises'
import { nativeChatScratchFolderFor } from '../../native-chat/conversation-files/native-chat-scratch-folder'
import { SETFACL, runAccountCommand } from './account-commands'
import { ORCA_AS, TEAM_ACCOUNT_ENV, areTeamAccountsEnabled } from './account-launch'

/** Opens the chat's scratch folder to the account its agent runs under, and to nobody else. */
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
  await openEarlierFiles(folder, uid).catch((error: unknown) =>
    console.warn(`[team] earlier files of chat ${sessionId} stay closed to its agent:`, error)
  )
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

/** Files belong to the account that ran the chat when they were made, such as its starter's before chats ran
 *  under their project's. Only that account can open them to another. */
async function openEarlierFiles(folder: string, uid: string): Promise<void> {
  const rules = await runAccountCommand('/usr/bin/getfacl', ['-cnp', '--', folder])
  const named = [...rules.matchAll(/^user:(\d+):/gm)].map(([, account = '']) => account)
  if (named.includes(uid)) {
    return
  }
  const open = (type: 'd' | 'f', rule: string): string[] => [
    '-type',
    type,
    '-exec',
    SETFACL,
    '-m',
    rule,
    '--',
    '{}',
    '+'
  ]
  for (const earlier of named.filter((account) => account !== String(process.getuid?.()))) {
    await runAccountCommand(ORCA_AS, [
      earlier,
      '--',
      '/usr/bin/find',
      folder,
      '-xdev',
      '-mindepth',
      '1',
      '-user',
      earlier,
      '(',
      ...open('d', `u:${uid}:rwx,d:u:${uid}:rwx`),
      '-o',
      ...open('f', `u:${uid}:rwX`),
      ')'
    ])
  }
}
