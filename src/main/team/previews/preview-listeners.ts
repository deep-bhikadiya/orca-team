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
const FOLDERS_OF_SOCKETS = `
import json, os, sys
wanted = {f'socket:[{inode}]': inode for inode in sys.argv[1:]}
for pid in filter(str.isdigit, os.listdir('/proc')):
    try:
        held = {os.readlink(f'/proc/{pid}/fd/{fd}') for fd in os.listdir(f'/proc/{pid}/fd')}
        for socket in held & wanted.keys():
            print(json.dumps([int(wanted[socket]), os.readlink(f'/proc/{pid}/cwd')]))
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

/** The working folders of an account's programs that hold these sockets, by socket. */
export async function foldersOfSockets(
  uid: number,
  inodes: readonly number[]
): Promise<Map<number, string[]>> {
  const args = [String(uid), '--', PYTHON, '-I', '-S', '-c', FOLDERS_OF_SOCKETS]
  // Another program of the same account can hold this one up.
  const printed = await Promise.race([
    runAccountCommand(ORCA_AS, [...args, ...inodes.map(String)]),
    new Promise<never>((_, reject) => {
      const late = new Error(`account ${uid} did not say where its programs run`)
      setTimeout(() => reject(late), LOOK_MS).unref()
    })
  ])
  const folders = new Map<number, string[]>()
  for (const line of printed.split('\n').filter(Boolean)) {
    const [inode, folder]: [number, string] = JSON.parse(line)
    folders.set(inode, [...(folders.get(inode) ?? []), folder])
  }
  return folders
}
