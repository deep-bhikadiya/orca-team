// Orca Team: with separate accounts no chat reaches the server with `orca`, as its socket is closed to other accounts. A
// bot works through that command, and so do the workers it starts in projects. So the chats of each project, and of each
// bot, have a socket of their own, in a folder that only their account can open. What it is for: team-bot-caller.ts.
import { randomBytes, randomUUID } from 'node:crypto'
import { chmod, mkdir, readdir, rename, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import {
  getRuntimeMetadataPath,
  type RuntimeMetadata
} from '#shared/remote-runtime/bootstrap/runtime-bootstrap'
import { UnixSocketTransport } from '../../runtime/rpc/transports/unix-socket-transport'
import { peopleToolPath } from '../accounts/account-launch'
import { PEOPLE_ROOT, areTeamAccountsEnabled } from '../accounts/given-files'

type DoorServer = {
  /** Given, not imported: what tells a chat's project would put most of the server in the desktop app's first load. */
  projectOf: (sessionId: string) => string | undefined
  /** The project whose account a project's chats run under: a person's chats without one share theirs. */
  sharedBy: (project: string) => string
  runtime: () => Pick<RuntimeMetadata, 'runtimeId' | 'startedAt'>
  /** What answers the calls that come in through the door of this project or bot's home. */
  listen: (project: string, authToken: string) => Parameters<UnixSocketTransport['onMessage']>[0]
}
type Door = { account: number; folder: string; opened: Promise<UnixSocketTransport> }

const DOOR_ENV = 'ORCA_CHAT_DOOR'
const ACCOUNT_FOLDERS = join(PEOPLE_ROOT, '.github')

let server: DoorServer | null = null
/** By project; a bot's home is one. */
const doors = new Map<string, Door>()

export function setChatDoorServer(next: DoorServer | null): void {
  server = next
}

const doorFolder = (account: number | string): string =>
  join(ACCOUNT_FOLDERS, String(account), 'orca')

/** The project whose door the commands of this chat go through. */
export function doorOfChat(sessionId: string): string | undefined {
  const project = server?.projectOf(sessionId)
  return project && server?.sharedBy(project)
}

/** Opens the door of this chat's project. Call after the account's own folder in `.github` is there. */
export async function openChatDoor(sessionId: string, account: number): Promise<void> {
  const project = doorOfChat(sessionId)
  if (project) {
    await openDoor(project, account)
  }
}

/** An agent can outlive the server, which then has to open the same door again. Closes those of projects that are gone. */
export async function keepChatDoors(
  projectOf: (account: number) => string | undefined
): Promise<void> {
  const wanted = new Map<string, number>()
  for (const account of await readdir(ACCOUNT_FOLDERS).catch(() => [])) {
    const project = projectOf(Number(account))
    if (project && (await isThere(doorFolder(account)))) {
      wanted.set(project, Number(account))
    }
  }
  for (const [project, door] of doors) {
    // One that is being opened now has no folder yet.
    await door.opened.catch(() => {})
    const isWanted = projectOf(door.account) === project && (await isThere(door.folder))
    if (!isWanted && doors.get(project) === door) {
      await closeDoor(project)
    }
  }
  for (const [project, account] of wanted) {
    await openDoor(project, account).catch((error: unknown) =>
      console.warn("[team] a project's chats can't reach the server:", error)
    )
  }
}

const isThere = (path: string): Promise<boolean> =>
  stat(path).then(
    () => true,
    () => false
  )

async function closeDoor(project: string): Promise<void> {
  const door = doors.get(project)
  doors.delete(project)
  await door?.opened.then((transport) => transport.stop()).catch(() => {})
}

async function openDoor(project: string, account: number): Promise<void> {
  const folder = doorFolder(account)
  const known = doors.get(project)
  if (!server || known?.folder === folder) {
    await known?.opened
    return
  }
  await closeDoor(project)
  const door = { account, folder, opened: open(server, project, folder) }
  doors.set(project, door)
  try {
    await door.opened
  } catch (error) {
    doors.delete(project)
    throw error
  }
}

async function open(
  host: DoorServer,
  project: string,
  folder: string
): Promise<UnixSocketTransport> {
  // Its folder has to be there: one made here would be open to every account.
  await mkdir(folder).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'EEXIST') {
      throw error
    }
  })
  await chmod(folder, 0o755)
  const endpoint = join(folder, 'orca.sock')
  const authToken = randomBytes(24).toString('hex')
  const transport = new UnixSocketTransport({ endpoint, kind: 'unix' })
  transport.onMessage(host.listen(project, authToken))
  await transport.start()
  // The folder decides who gets here.
  await chmod(endpoint, 0o666)
  const metadata: RuntimeMetadata = {
    ...host.runtime(),
    pid: process.pid,
    transports: [{ kind: 'unix', endpoint }],
    authToken
  }
  const file = getRuntimeMetadataPath(folder)
  const made = `${file}.${randomUUID()}`
  await writeFile(made, JSON.stringify(metadata))
  await chmod(made, 0o644)
  await rename(made, file)
  return transport
}

/** What `orca` in this chat's commands needs to reach the server, where the server's own folder is closed to them. */
export function chatCommandEnv(
  sessionId: string,
  env: Readonly<Record<string, string>>
): Record<string, string> {
  if (!areTeamAccountsEnabled()) {
    return { ...env }
  }
  const project = doorOfChat(sessionId)
  const door = project ? doors.get(project) : undefined
  return {
    ...env,
    ...(env.ORCA_CLI_COMMAND ? { ORCA_CLI_COMMAND: peopleToolPath(env.ORCA_CLI_COMMAND) } : {}),
    ...(door ? { ORCA_USER_DATA_PATH: door.folder, [DOOR_ENV]: door.folder } : {})
  }
}

/** The `orca` command names the server's own folder whatever its surroundings say. In a chat, its door goes first. */
export function launcherWithChatDoor(launcher: string): string {
  const door = `if [ -n "\${${DOOR_ENV}:-}" ]; then export ORCA_USER_DATA_PATH="$${DOOR_ENV}"; fi`
  return areTeamAccountsEnabled() ? launcher.replace('\nunset ', `\n${door}\nunset `) : launcher
}
