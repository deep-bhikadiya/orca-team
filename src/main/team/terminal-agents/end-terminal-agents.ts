// Orca Team: ends AI agents that somebody starts in a terminal, whoever pays for them. Nothing can keep people
// from installing a program in their own home folder, so this looks at what runs, every second or so.
import { constants } from 'node:fs'
import { open } from 'node:fs/promises'
import { ONLY_IN_CHATS, agentsRunOnlyInChats } from '../agents-in-chats'
import { areTeamAccountsEnabled } from '../accounts/account-launch'
import { isAgentProgram } from './agent-programs'
import { terminalPrograms, type TerminalProgram } from './terminal-programs'

/** Without separate accounts each look starts `ps`, which takes a second by itself on a busy Mac. */
const lookEveryMs = (): number => (areTeamAccountsEnabled() ? 1_000 : 3_000)
/** Leaves the full screen, mouse and keyboard modes that a stopped program can't leave itself. */
const PLAIN_SCREEN =
  '\x1b[?1049l\x1b[?1000l\x1b[?1002l\x1b[?1003l\x1b[?1006l\x1b[?1004l\x1b[?2004l\x1b[<u\x1b[?25h\x1b[0m'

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
  const agents = (await terminalPrograms()).filter(({ command, name }) =>
    isAgentProgram(command, name)
  )
  const told = new Set<string>()
  for (const agent of agents) {
    if (agent.tty && !told.has(agent.tty)) {
      told.add(agent.tty)
      await tell(agent.tty).catch(() => undefined)
    }
    end(agent)
  }
}

/** Before the program ends, so that the shell's next prompt comes below it. */
async function tell(tty: string): Promise<void> {
  const flags = constants.O_WRONLY | constants.O_NOCTTY | constants.O_NONBLOCK
  const terminal = await open(tty, flags)
  await terminal
    .write(`${PLAIN_SCREEN}\r\n${ONLY_IN_CHATS} Start a chat instead.\r\n`)
    .finally(() => terminal.close())
}

function end({ pid }: TerminalProgram): void {
  try {
    process.kill(pid, 'SIGKILL')
  } catch {
    // It ended by itself in the meantime.
  }
}
