// Orca Team: each person's own home folder in the server container, and the few folders of the server's
// that a person's terminal needs to read: the shell setup, the `orca` command and the status hooks.
import { chmod, mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { SETFACL, letPeopleThrough, runAccountCommand } from './account-commands'
import { ORCA_AS, personFolder, personHome, personTmp } from './account-launch'

/** Nothing secret is kept in these; new files in them are readable by everyone. */
const READABLE = [
  'shell-wrappers',
  'cli',
  'claude-agent-view',
  'claude-hook-plugin',
  'omp-managed-status-extension'
]
const HOOK_ENDPOINTS = ['endpoint.env', 'endpoint.curl']
const EVERYONE_READS = 'u::rwX,g::rX,o::rX'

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

export async function openServerTools(userDataPath: string): Promise<void> {
  const open = new Set(READABLE.map((name) => join(userDataPath, name)))
  for (const folder of open) {
    await mkdir(folder, { recursive: true })
    await runAccountCommand(SETFACL, [
      '-R',
      '-m',
      `${EVERYONE_READS},d:u::rwx,d:g::rx,d:o::rx`,
      '--',
      folder
    ])
  }
  const hooks = join(userDataPath, 'agent-hooks')
  await mkdir(hooks, { recursive: true, mode: 0o700 })
  await letPeopleThrough(hooks, () => false)
  await letPeopleThrough(userDataPath, (child) => open.has(child) || child === hooks)
  await letPeopleThrough(join(userDataPath, '..'), (child) => child === userDataPath)
  await openHookEndpoints(userDataPath)
}

/** The server writes these anew when it starts, closed to others. */
export async function openHookEndpoints(userDataPath: string): Promise<void> {
  for (const name of HOOK_ENDPOINTS) {
    await chmod(join(userDataPath, 'agent-hooks', name), 0o644).catch(() => {})
  }
}
