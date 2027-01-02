// Orca Team: the AI agents that run in people's terminals. With separate accounts, every program under a person's
// own account came from one of their terminals. Without, chats run under the same account, so this goes by the
// terminal a program came from.
import { execFile } from 'node:child_process'
import { readFile, readdir, stat } from 'node:fs/promises'
import { promisify } from 'node:util'
import { listRegisteredPtys } from '../../memory/pty-registry'
import { ORCA_STRUCTURED_SESSION_ENV } from '#shared/agent-launch/environment/structured-session-marker'
import type { ProcessTableRow } from '#shared/process-observation/tables/process-table-snapshot'
import { getProcessTableSnapshot } from '#shared/process-observation/tables/process-table-snapshot-reader'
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

const deviceOf = (row: ProcessTableRow | undefined): string | null =>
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
    ? (await promisify(execFile)('ps', ['-Eww', '-o', 'command=', '-p', String(pid)])).stdout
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

type PersonProgram = TerminalAgent & { ppid: number; command: string; name: string }

async function agentsOfPeople(): Promise<TerminalAgent[]> {
  const pids = (await readdir('/proc')).filter((name) => /^\d+$/.test(name))
  const read = await Promise.all(pids.map((pid) => programOfPerson(pid).catch(() => null)))
  const programs = new Map(read.flatMap((program) => (program ? [[program.pid, program]] : [])))
  return [...programs.values()]
    .filter(({ command, name }) => isAgentProgram(command, name))
    .map((agent) => ({ pid: agent.pid, tty: ancestors(agent, programs).at(-1)?.tty ?? null }))
}

async function programOfPerson(pid: string): Promise<PersonProgram | null> {
  const at = `/proc/${pid}`
  const { uid: owner } = await stat(at)
  // Codex closes itself to other programs, and then belongs to root here; only its status says whose it is.
  const uid = owner === 0 ? accountIn(await readFile(`${at}/status`, 'utf8')) : owner
  if (!isPersonAccount(uid)) {
    return null
  }
  const [command, line] = await Promise.all([
    readFile(`${at}/cmdline`, 'utf8'),
    readFile(`${at}/stat`, 'utf8')
  ])
  const end = line.lastIndexOf(')')
  const [state, ppid, , , device] = line.slice(end + 2).split(' ')
  if (state === 'Z' || state === 'X') {
    return null
  }
  return {
    pid: Number(pid),
    ppid: Number(ppid),
    command: command.replaceAll('\0', ' ').trim(),
    name: line.slice(line.indexOf('(') + 1, end),
    tty: terminalNamed(Number(device))
  }
}

const accountIn = (status: string): number => Number(/^Uid:\s+(\d+)/m.exec(status)?.[1])

/** The kernel's number for a terminal; 136 is the first of its kind that Orca's have. */
function terminalNamed(device: number): string | null {
  const kind = (device >> 8) & 0xfff
  const number = (device & 0xff) | ((device >>> 12) & 0xfff00)
  return kind === 136 ? `/dev/pts/${number}` : null
}
