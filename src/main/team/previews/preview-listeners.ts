// Orca Team: which programs answer on the server's ports, and whose they are. All accounts share one network,
// so a port alone says nothing: the account comes from the kernel, and the folder from the program itself.
import { readFile } from 'node:fs/promises'
import {
  PROC_NET_TCP_LISTEN_STATE,
  parseProcNetTcpEndpoint,
  parseProcNetTcpRows
} from '../../ports/linux-proc-net-tcp-rows'
import { runAccountCommand } from '../accounts/account-commands'
import { ORCA_AS } from '../accounts/account-launch'

const PYTHON = '/usr/bin/python3'
const LOOK_MS = 5_000

/** Runs as the account itself: nobody else may look into its programs, the server included. */
const HOLDERS_OF_SOCKETS = `
import json, os, sys
wanted = {f'socket:[{inode}]': inode for inode in sys.argv[1:]}
def command(pid):
    # Some tools give the programs they start only a part of their own environment.
    while pid != '0':
        try:
            with open(f'/proc/{pid}/environ', 'rb') as environ:
                for one in environ.read().split(b'\\0'):
                    if one.startswith(b'ORCA_PREVIEW_APP='):
                        return one.decode(errors='replace').rpartition('=')[2].rpartition('.')[2]
            with open(f'/proc/{pid}/stat', errors='replace') as stat:
                pid = stat.read().rpartition(')')[2].split()[1]
        except OSError:
            break
for pid in filter(str.isdigit, os.listdir('/proc')):
    try:
        held = {os.readlink(f'/proc/{pid}/fd/{fd}') for fd in os.listdir(f'/proc/{pid}/fd')}
        for socket in held & wanted.keys():
            print(json.dumps([int(wanted[socket]), os.readlink(f'/proc/{pid}/cwd'), command(pid)]))
    except OSError:
        pass
`

export type Listener = { host: string; port: number; uid: number; inode: number }

export async function readListeners(): Promise<Listener[]> {
  const tables = await Promise.all(
    ['/proc/net/tcp', '/proc/net/tcp6'].map((table) => readFile(table, 'utf8').catch(() => ''))
  )
  return tables.flatMap(parseProcNetTcpRows).flatMap(({ state, localAddress, uid, inode }) => {
    const at = state === PROC_NET_TCP_LISTEN_STATE ? parseProcNetTcpEndpoint(localAddress) : null
    return at && inode !== 0 ? [{ ...at, uid, inode }] : []
  })
}

/** The programs that hold a socket: where they work, and which command it was if the server itself runs it. */
export type Holders = { folders: string[]; commandHash: string | null }

/** Those of an account that hold these sockets, by socket. */
export async function holdersOfSockets(
  uid: number,
  inodes: readonly number[]
): Promise<Map<number, Holders>> {
  const args = [String(uid), '--', PYTHON, '-I', '-S', '-c', HOLDERS_OF_SOCKETS]
  // Another program of the same account can hold this one up.
  const printed = await Promise.race([
    runAccountCommand(ORCA_AS, [...args, ...inodes.map(String)]),
    new Promise<never>((_, reject) => {
      const late = new Error(`account ${uid} did not say where its programs run`)
      setTimeout(() => reject(late), LOOK_MS).unref()
    })
  ])
  const holders = new Map<number, Holders>()
  for (const line of printed.split('\n').filter(Boolean)) {
    const [inode, folder, commandHash]: [number, string, string | null] = JSON.parse(line)
    const { folders = [], commandHash: known = null } = holders.get(inode) ?? {}
    holders.set(inode, { folders: [...folders, folder], commandHash: known ?? commandHash })
  }
  return holders
}
