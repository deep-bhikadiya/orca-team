// Orca Team: which Linux account is at the other end of a connection from inside this container. A program
// can claim any name, but not another account's connection.
import { readFile } from 'node:fs/promises'

/** Undefined when it can't be told, which callers treat as nobody. */
export async function accountOfConnection(
  clientPort: number,
  serverPort: number
): Promise<number | undefined> {
  const look = async (): Promise<number | undefined> =>
    accountInTable(await readFile('/proc/net/tcp', 'utf8').catch(() => ''), clientPort, serverPort)
  // The table is read in parts while it changes, so one look can miss a row.
  return (await look()) ?? look()
}

const ESTABLISHED = '01'
const localhost = (port: number): string =>
  `0100007F:${port.toString(16).toUpperCase().padStart(4, '0')}`

/** The client's own row: from its port to ours. The row of our end has the two the other way round. */
export function accountInTable(
  table: string,
  clientPort: number,
  serverPort: number
): number | undefined {
  for (const line of table.split('\n').slice(1)) {
    const [, from, to, state, , , , uid] = line.trim().split(/\s+/)
    if (
      from === localhost(clientPort) &&
      to === localhost(serverPort) &&
      state === ESTABLISHED &&
      uid !== undefined
    ) {
      return Number(uid)
    }
  }
  return undefined
}
