// Orca Team: the programs that run in people's terminals. With separate accounts those are the ones under a
// person's own account, wherever they were started. Without, the ones that a terminal's shell started.
import { readFile, readdir, stat } from 'node:fs/promises'
import { listRegisteredPtys } from '../../memory/pty-registry'
import {
  collectDescendantsFromIndex,
  getProcessTableIndex
} from '../../../shared/process-observation/tables/process-table-index'
import { getProcessTableSnapshot } from '../../../shared/process-observation/tables/process-table-snapshot-reader'
import { areTeamAccountsEnabled, isPersonAccount } from '../accounts/account-launch'

export type TerminalProgram = { pid: number; command: string; name?: string; tty: string | null }

export const terminalPrograms = (): Promise<TerminalProgram[]> =>
  areTeamAccountsEnabled() ? programsOfPeople() : programsOfShells()

async function programsOfShells(): Promise<TerminalProgram[]> {
  const shells = listRegisteredPtys().flatMap(({ pid }) => pid ?? [])
  if (shells.length === 0) {
    return []
  }
  const table = getProcessTableIndex(await getProcessTableSnapshot())
  const rows = shells.flatMap((pid) => {
    const shell = table.byPid.get(pid)
    return [...(shell ? [shell] : []), ...collectDescendantsFromIndex(table, pid)]
  })
  return rows.map(({ pid, command, tty }) => ({
    pid,
    command,
    tty: tty && /^(?:pts\/|tty)\w+$/.test(tty) ? `/dev/${tty}` : null
  }))
}

async function programsOfPeople(): Promise<TerminalProgram[]> {
  const pids = (await readdir('/proc')).filter((name) => /^\d+$/.test(name))
  const found = await Promise.all(pids.map((pid) => programOfPerson(pid).catch(() => null)))
  return found.filter((program) => program !== null)
}

async function programOfPerson(pid: string): Promise<TerminalProgram | null> {
  const at = `/proc/${pid}`
  const { uid: owner } = await stat(at)
  // Codex closes itself to other programs, and then belongs to root here; only its status says whose it is.
  const uid = owner === 0 ? accountIn(await readFile(`${at}/status`, 'utf8')) : owner
  if (!isPersonAccount(uid)) {
    return null
  }
  const [command, state] = await Promise.all([
    readFile(`${at}/cmdline`, 'utf8'),
    readFile(`${at}/stat`, 'utf8')
  ])
  const end = state.lastIndexOf(')')
  return {
    pid: Number(pid),
    command: command.replaceAll('\0', ' ').trim(),
    name: state.slice(state.indexOf('(') + 1, end),
    tty: terminalNamed(Number(state.slice(end + 2).split(' ')[4]))
  }
}

const accountIn = (status: string): number => Number(/^Uid:\s+(\d+)/m.exec(status)?.[1])

/** The kernel's number for a terminal; 136 is the first of its kind that Orca's have. */
function terminalNamed(device: number): string | null {
  const kind = (device >> 8) & 0xfff
  const number = (device & 0xff) | ((device >>> 12) & 0xfff00)
  return kind === 136 ? `/dev/pts/${number}` : null
}
