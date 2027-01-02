// Orca Team: the AI agents that run in people's terminals. With separate accounts, every program under a person's
// own account came from one of their terminals. Without, chats run under the same account, so this goes by the
// terminal a program came from.
import { readFile } from 'node:fs/promises'
import { runProcess } from '@orca/process-host'
import { listRegisteredPtys } from '../../memory/pty-registry'
import { ORCA_STRUCTURED_SESSION_ENV } from '#shared/agent-launch/environment/structured-session-marker'
import { getProcessTableSnapshot } from '#shared/process-observation/tables/process-table-snapshot-reader'
import { runAccountCommand } from '../accounts/account-commands'
import { areTeamAccountsEnabled, isPersonAccount } from '../accounts/account-launch'
import { isAgentProgram } from './agent-programs'

/** `tty` is the terminal that Orca opened, never one that a program such as tmux made in it. */
export type TerminalAgent = { pid: number; tty: string | null }

const PANE = 'ORCA_PANE_KEY'

export const agentsInTerminals = (): Promise<TerminalAgent[]> =>
  areTeamAccountsEnabled() ? agentsOfPeople() : agentsOfShells()

async function agentsOfShells(): Promise<TerminalAgent[]> {
  const rows = await getProcessTableSnapshot()
  const shells = new Set(listRegisteredPtys().flatMap(({ pid }) => pid ?? []))
  const byPid = new Map(rows.map((row) => [row.pid, row]))
  const ttys = new Set([...shells].flatMap((pid) => deviceOf(byPid.get(pid)) ?? []))
  const agents = rows.filter((row) => !/^[ZX]/.test(row.stat) && isAgentProgram(row.command))
  const found = await Promise.all(
    agents.map(async (row) => {
      const shell = ancestors(row, byPid).find(({ pid }) => shells.has(pid))
      const tty = deviceOf(shell ?? row)
      if (shell || (tty && ttys.has(tty))) {
        return { pid: row.pid, tty }
      }
      // In tmux, or sent to the background: it has left the shell, but still has what the shell gave it.
      return (await startedInPane(row.pid)) ? { pid: row.pid, tty: null } : null
    })
  )
  return found.filter((agent) => agent !== null)
}

const deviceOf = (row: { tty?: string } | undefined): string | null =>
  row?.tty && /^(?:pts\/|tty)\w+$/.test(row.tty) ? `/dev/${row.tty}` : null

/** In a terminal of this server: the same computer may run someone's own Orca, whose terminals are theirs. */
async function startedInPane(pid: number): Promise<boolean> {
  const { ORCA_USER_DATA_PATH: server, [PANE]: pane } = process.env
  const given = ` ${await environmentOf(pid).catch(() => '')} `.replaceAll('\0', ' ')
  return (
    given.includes(` ORCA_USER_DATA_PATH=${server} `) &&
    given.includes(` ${PANE}=`) &&
    // A server that was itself started in a terminal hands that terminal's pane to all it starts.
    !(pane && given.includes(` ${PANE}=${pane} `)) &&
    !given.includes(` ${ORCA_STRUCTURED_SESSION_ENV}=`)
  )
}

async function environmentOf(pid: number): Promise<string> {
  if (process.platform === 'linux') {
    return readFile(`/proc/${pid}/environ`, 'utf8')
  }
  return process.platform === 'darwin'
    ? runAccountCommand('ps', ['-Eww', '-o', 'command=', '-p', String(pid)])
    : ''
}

/** The program itself and those that started it, as far as they are in the list. */
function ancestors<Row extends { ppid: number }>(
  program: Row,
  byPid: ReadonlyMap<number, Row>
): Row[] {
  const found = new Set<Row>()
  for (let at: Row | undefined = program; at && !found.has(at); at = byPid.get(at.ppid)) {
    found.add(at)
  }
  return [...found]
}

const COLUMNS = ['pid=', 'ppid=', 'ruid=', 'stat=', 'tty=', 'comm:20=', 'args=']
const PROGRAM = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+([^\sZX]\S*)\s+(\S+)\s+(.{1,20}) ?(.*)$/

async function agentsOfPeople(): Promise<TerminalAgent[]> {
  // `ps` and not `/proc`: with hundreds of programs, reading their files takes the server ten times the work.
  // Its `ruid` is also right for Codex, which closes itself to other programs and then seems to be root's.
  const { stdout } = await runProcess({
    program: 'ps',
    args: ['--cols', '8000', '-eo', COLUMNS.join()],
    timeoutMs: 10_000,
    maxOutputBytes: 32 * 1024 * 1024
  })
  const programs = new Map(
    stdout.split('\n').flatMap((line) => {
      const [, pid, ppid, account, , tty, name, command] = PROGRAM.exec(line) ?? []
      return pid && isPersonAccount(Number(account))
        ? [[Number(pid), { pid: Number(pid), ppid: Number(ppid), tty, name: name.trim(), command }]]
        : []
    })
  )
  return [...programs.values()]
    .filter(({ command, name }) => isAgentProgram(command, name))
    .map((agent) => ({ pid: agent.pid, tty: deviceOf(ancestors(agent, programs).at(-1)) }))
}
