// Orca Team: each person's own home folder in the server container.
import { mkdir } from 'node:fs/promises'
import { SETFACL, runAccountCommand } from './account-commands'
import { ORCA_AS, personFolder, personHome, personTmp } from './account-launch'

/** Makes the person's folder. The server owns the outer one, which only that person can enter; what is
 *  in it is theirs, as ssh and others insist. */
export async function preparePersonHome(uid: number): Promise<void> {
  const folder = personFolder(uid)
  await mkdir(folder, { recursive: true, mode: 0o700 })
  await runAccountCommand(SETFACL, [
    '--set',
    `u::rwx,u:${uid}:rwx,g::---,o::---,m::rwx`,
    '--',
    folder
  ])
  await runAccountCommand(ORCA_AS, [
    String(uid),
    '--',
    '/bin/mkdir',
    '-p',
    '-m',
    '700',
    '--',
    personHome(uid),
    personTmp(uid)
  ])
}
