// Orca Team: the settings that send a project's Git and gh to the go-between. They hold an id, never a token: the
// project's own programs can read them.
import { randomUUID } from 'node:crypto'
import { chmod, mkdir, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { TeamDirectoryUser } from '../authz/team-directory'

export type GitDoor = {
  port: number
  projectOf: (account: number) => string | undefined
  /** How the remotes of a project's linked repositories start, beside the usual ways. */
  addressStarts: (project: string) => readonly string[]
  /** Holds a folder for each project's account, with the settings of its chats. */
  root: string
  /** Lets an account, and nobody else, read a folder of the server's. */
  letRead: (folder: string, account: number) => Promise<void>
  /** Listens for the gh of a project's chats at a path in its folder. Without it only Git gets settings. */
  openGh?: (account: number, path: string) => Promise<void>
  user: (userId: string) => TeamDirectoryUser | undefined
  writerOf: (sessionId: string) => string | null
}

type Command = { project: string; userId: string; mayPush: boolean }

/** Longer than any push should take. A hook that hangs must not keep its id forever. */
const LONGEST_COMMAND_MS = 2 * 60 * 60_000

let door: GitDoor | null = null
const commands = new Map<string, Command>()
/** The project account of each chat that got settings since the server started, and the last write of them. */
const chats = new Map<string, { uid: number; written: Promise<void> }>()

export function setGitDoor(next: GitDoor | null): void {
  door = next
  commands.clear()
  chats.clear()
}

/** The command a one-time id was made for, for as long as it runs. */
export const runningCommand = (id: string): Command | undefined => commands.get(id)

const GITHUB = 'http://github.com/'
const USUAL_STARTS = [
  'https://github.com/',
  'https://www.github.com/',
  'git://github.com/',
  'git@github.com:',
  'ssh://git@github.com/',
  'ssh://git@github.com:22/',
  'ssh://git@ssh.github.com:443/'
]

/** The start of a remote's address, up to `owner/name`, if Git wouldn't be sent to the go-between without
 *  it. Null also when it seems to hold a password or token, which must not be kept or shown. */
export function unusualStart(address: string): string | null {
  const start = /^(.*[/:])[^/:]+\/[^/]+?\/?$/.exec(address.trim())?.[1]
  const user = start && /^(?:(?:https|ssh):\/\/([\w-]{1,39})@|([\w-]{1,39})@)/.exec(start)
  return start &&
    user &&
    !USUAL_STARTS.includes(start) &&
    !/^(?:gh[a-z]_|github_pat_|x-access-token|oauth2)/i.test(user[1] ?? user[2] ?? '')
    ? start
    : null
}

/** For github.com only: other hosts, and what a push of large files sends elsewhere, go there directly. */
function settings({ port, addressStarts }: GitDoor, project: string, id: string) {
  const all: [section: string, key: string, value: string][] = [
    [`http.${GITHUB}`, 'proxy', `http://${encodeURIComponent(id)}:x@127.0.0.1:${port}`],
    [`http.${GITHUB}`, 'proxyAuthMethod', 'basic'],
    // Empty: forgets every helper that was set before.
    ['credential', 'helper', '']
  ]
  for (const start of [...USUAL_STARTS, ...addressStarts(project)]) {
    all.push([`url.${GITHUB}`, 'insteadOf', start])
  }
  return all
}

const quoted = (text: string): string => `'${text.replaceAll("'", `'\\''`)}'`
const parameter = (key: string, value: string): string => `${quoted(key)}=${quoted(value)}`

export type OneTimeGit = { env: Record<string, string>; end: () => void }

/** For one Git command that Orca runs in a project for a person, beside the settings it already has. Call
 *  `end` once the command is gone: the project's programs could read its id for as long as it ran. */
export function oneTimeGitEnv(
  command: Command,
  { GIT_CONFIG_PARAMETERS: before }: NodeJS.ProcessEnv = {}
): OneTimeGit {
  if (!door) {
    return { env: {}, end: () => {} }
  }
  const id = `once-${randomUUID()}`
  commands.set(id, command)
  const end = (): void => {
    clearTimeout(longest)
    commands.delete(id)
  }
  const longest = setTimeout(end, LONGEST_COMMAND_MS).unref()
  return {
    env: {
      GIT_CONFIG_PARAMETERS: [
        ...(before ? [before] : []),
        ...settings(door, command.project, id).map(([section, key, value]) =>
          parameter(`${section}.${key}`, value)
        )
      ].join(' ')
    },
    end
  }
}

/** The project whose account Orca's own Git is about to run under. */
export const projectOfAccount = (account: number): string | undefined => door?.projectOf(account)

/** All that a chat's programs need for GitHub, by Git and by gh, without anyone's token. They run under `uid`,
 *  its project's account. */
export async function chatGithubEnv(
  sessionId: string,
  uid: number
): Promise<Record<string, string>> {
  if (!door) {
    throw new Error('Chats can not reach GitHub yet.')
  }
  const folder = join(door.root, String(uid))
  await mkdir(folder, { recursive: true, mode: 0o700 })
  await chmod(door.root, 0o711)
  await door.letRead(folder, uid)
  chats.set(sessionId, { uid, written: Promise.resolve() })
  await writeChatGitFile(sessionId, door.writerOf(sessionId))
  // Not GIT_CONFIG_COUNT: agents drop variables with KEY in their name, and Git then refuses to run.
  return {
    GIT_CONFIG_PARAMETERS: parameter('include.path', chatGitFile(door, sessionId, uid)),
    GIT_TERMINAL_PROMPT: '0',
    ...(door.openGh ? await ghEnv(door.openGh, folder, sessionId, uid) : {})
  }
}

async function ghEnv(
  open: NonNullable<GitDoor['openGh']>,
  folder: string,
  sessionId: string,
  uid: number
): Promise<Record<string, string>> {
  const socket = join(folder, 'gh.sock')
  const id = encodeURIComponent(sessionId)
  const token = JSON.stringify(id)
  const config = join(folder, `${id}.gh`)
  await mkdir(config, { recursive: true })
  await chmod(config, 0o755)
  // The version keeps gh from rewriting files that it can only read.
  await putFile(
    join(config, 'config.yml'),
    `version: "1"\ngit_protocol: https\nprompt: disabled\ntelemetry: disabled\nhttp_unix_socket: ${JSON.stringify(socket)}\n`
  )
  // gh wants a token to start at all. The door puts the right one in place of this id.
  await putFile(
    join(config, 'hosts.yml'),
    `github.com:\n    users:\n        orca:\n            oauth_token: ${token}\n    user: orca\n    oauth_token: ${token}\n    git_protocol: https\n`
  )
  // A chat goes on without gh, which then says that it can't connect.
  await open(uid, socket).catch((error: unknown) =>
    console.warn('[team] gh in chats can not reach GitHub:', error)
  )
  // Empty rather than gone: gh passes over an empty one, but some package managers stop at a missing one.
  return { GH_CONFIG_DIR: config, GH_TOKEN: '', GITHUB_TOKEN: '', GH_NO_UPDATE_NOTIFIER: '1' }
}

/** Never seen half written. Named apart, because a chat can be started twice at once. */
async function putFile(file: string, text: string): Promise<void> {
  const made = `${file}.${randomUUID()}.new`
  await writeFile(made, text)
  await chmod(made, 0o644)
  await rename(made, file)
}

const chatGitFile = ({ root }: GitDoor, sessionId: string, uid: number): string =>
  join(root, String(uid), `${encodeURIComponent(sessionId)}.gitconfig`)

/** Has a chat's commits carry the name of its last writer. Nothing to do for a chat without settings. */
export async function writeChatGitFile(sessionId: string, writer: string | null): Promise<void> {
  const chat = chats.get(sessionId)
  const project = chat && door?.projectOf(chat.uid)
  if (!door || !chat || project === undefined) {
    return
  }
  const file = chatGitFile(door, sessionId, chat.uid)
  const person = writer === null ? undefined : door.user(writer)
  const text = [
    ['user', 'name', person ? person.gitName?.trim() || person.displayName : 'Orca agent'],
    ['user', 'email', person ? person.gitEmail?.trim() || person.email : 'agent@orca.invalid'],
    ...settings(door, project, sessionId)
  ].map(([section = '', key, value = '']) => `${header(section)}\n\t${key} = ${inFile(value)}\n`)
  // One after the other, so of two messages at once the later one's name stays.
  chat.written = chat.written.catch(() => {}).then(() => putFile(file, text.join('')))
  await chat.written
}

function header(section: string): string {
  const [name, ...rest] = section.split('.')
  return rest.length === 0 ? `[${name}]` : `[${name} ${inFile(rest.join('.'))}]`
}

const inFile = (value: string): string =>
  `"${value
    .replaceAll('\\', '\\\\')
    .replaceAll('"', '\\"')
    .replaceAll(/[\r\n]+/g, ' ')}"`
