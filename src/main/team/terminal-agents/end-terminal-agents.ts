// Orca Team: ends AI agents that somebody starts in a terminal, whoever pays for them. Nothing can keep people
// from installing a program in their own home folder, so this looks at what runs, every second or so.
import { constants } from 'node:fs'
import { open } from 'node:fs/promises'
import { ONLY_IN_CHATS, agentsRunOnlyInChats } from '../agents-in-chats'
import { areTeamAccountsEnabled } from '../accounts/account-launch'
import { runAccountCommand } from '../accounts/account-commands'
import { PROCESS_BOUNDARY_GROUND } from '#shared/terminal/protocol/input-modes/terminal-mode-reset-profiles'
import { agentsInTerminals } from './terminal-programs'

/** Without separate accounts each look starts `ps`, which takes a second by itself on a busy Mac. */
const lookEveryMs = (): number => (areTeamAccountsEnabled() ? 1_000 : 3_000)
let timer: ReturnType<typeof setTimeout> | null = null

export function endAgentsInTerminals(): void {
  if (timer || !agentsRunOnlyInChats()) {
    return
  }
  const look = (): void => {
    void endOnce()
      .catch((error: unknown) =>
        console.warn('[team] could not look for agents in terminals:', error)
      )
      .finally(() => {
        timer = setTimeout(look, lookEveryMs())
        timer.unref()
      })
  }
  timer = setTimeout(look, lookEveryMs())
  timer.unref()
}

async function endOnce(): Promise<void> {
  const agents = await agentsInTerminals()
  const terminals = new Set(agents.flatMap(({ tty }) => tty ?? []))
  // Before they end, so that the shell takes over a usable terminal and its next prompt comes below the message.
  await Promise.all([...terminals].map((tty) => takeBack(tty).catch(() => undefined)))
  for (const { pid } of agents) {
    try {
      process.kill(pid, 'SIGKILL')
    } catch {
      // It ended by itself in the meantime.
    }
  }
}

/** An agent turns echo and Ctrl+C off and may fill the whole screen. Killed, it can't undo that itself. */
async function takeBack(tty: string): Promise<void> {
  const flags = constants.O_WRONLY | constants.O_NOCTTY | constants.O_NONBLOCK
  const terminal = await open(tty, flags)
  await terminal
    .write(`${PROCESS_BOUNDARY_GROUND}\r\n${ONLY_IN_CHATS} Start a chat instead.\r\n`)
    .finally(() => terminal.close())
  await runAccountCommand('stty', [
    process.platform === 'darwin' ? '-f' : '-F',
    tty,
    'sane',
    'iutf8'
  ])
}
