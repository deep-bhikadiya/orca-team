// Orca Team: starts a program under a person's or a project's own account in the server container. Used by
// the server and by its terminal daemon, so it knows them only by the account number in the program's
// environment, which the server sets last.
import { randomUUID } from 'node:crypto'
import { mkdir, mkdtemp } from 'node:fs/promises'
import { join } from 'node:path'
import { readFolderAccounts } from '@orca/process-host/folder-accounts'
import { TEAM_PROVIDER_ENV_KEYS } from '#shared/team/provider-env-keys'
import { isTeamModeEnabled } from '../is-team-mode'
import { BOT_HOMES, PEOPLE_ROOT, areTeamAccountsEnabled } from './given-files'
import { viewFor } from './own-view-launch'
import { applyAddedAccounts, withPersonHookFile } from './added-account-launch'
import { publishServerTools, withPublishedTools } from './server-tools'

export {
  BOT_HOMES,
  GIVEN_FILES,
  PEOPLE_CHATS,
  PEOPLE_ROOT,
  areTeamAccountsEnabled,
  chatFilesRoot,
  givenFiles
} from './given-files'

/** The account a program is to run as. Set by the server only. */
export const TEAM_ACCOUNT_ENV = 'ORCA_TEAM_ACCOUNT'
export const ORCA_AS = '/usr/local/lib/orca-team/orca-as'
export const SERVER_HOME = '/home/orca'
/** Where a project must be for people's own accounts to open it. */
export const PROJECT_ROOTS = ['/workspaces', `${SERVER_HOME}/orca`]
/** Where people's chats without a project are. */
export const NO_PROJECT_SHELF = `${SERVER_HOME}/orca/no-project`
/** Only the server makes folders in these. */
export const CLOSED_SHELVES = [NO_PROJECT_SHELF, BOT_HOMES]
/** Where Orca puts new projects and worktrees. They hold everyone's, so none opens as a project itself. */
export const PROJECT_SHELVES = [
  `${SERVER_HOME}/orca/projects`,
  `${SERVER_HOME}/orca/workspaces`,
  ...CLOSED_SHELVES
]
/** Copies of project skills, a folder for each bot. */
export const BOT_SKILLS = join(PEOPLE_ROOT, '.skills')
export const PEOPLE_TOOLS = join(PEOPLE_ROOT, '.tools')
export const SHARED_SIGN_INS = join(PEOPLE_ROOT, '.sign-ins')

/** A new folder inside a project that the project's own git can use: it takes the project's rights as it is
 *  made. Changing them afterwards could be aimed at another folder through a link. */
export async function makeProjectTemp(prefix: string): Promise<string> {
  if (!areTeamAccountsEnabled()) {
    return mkdtemp(prefix)
  }
  const folder = `${prefix}${randomUUID()}`
  await mkdir(folder)
  return folder
}

/** The folder for everyone's projects hands its access list down, and Git refuses to start in a folder that
 *  others could write in. A new project's opens to its people once it is one. */
export const newProjectFolderMode = (): number | undefined =>
  areTeamAccountsEnabled() ? 0o755 : undefined

/** The mode to make a file with that someone imports. It becomes the server's own, so one that is private on their
 *  computer would be closed to everyone here. The project's folder decides who can open it, and anywhere else the
 *  server's umask keeps it private. */
export function importedFileMode(ownMode: number | undefined): number | undefined {
  if (ownMode === undefined || !areTeamAccountsEnabled()) {
    return ownMode
  }
  return ownMode & 0o100 ? 0o777 : 0o666
}

/** What the server's own home stands for in these must become the person's. */
const HOME_KEYS = [
  'PATH',
  'NPM_CONFIG_PREFIX',
  'ORCA_CLAUDE_CONFIG_DIR',
  'CLAUDE_CONFIG_DIR',
  'CODEX_HOME'
]
const KEPT_TEAM_KEYS = new Set(['ORCA_TEAM_USER_ID', 'ORCA_TEAM_USER_EMAIL', 'ORCA_TEAM_USER_NAME'])

const FIXED_GIT_NAME = [
  'GIT_AUTHOR_NAME',
  'GIT_AUTHOR_EMAIL',
  'GIT_COMMITTER_NAME',
  'GIT_COMMITTER_EMAIL'
]
/** Everyone in a project can read what its programs get, so a token set for all agents stays out. */
export const NO_TOKENS = {
  GH_TOKEN: '',
  GITHUB_TOKEN: '',
  GH_ENTERPRISE_TOKEN: '',
  GITHUB_ENTERPRISE_TOKEN: ''
}
/** People's own numbers are lower. */
export const isProjectAccount = (uid: number): boolean => uid > 30_000
export const isPersonAccount = (uid: number): boolean => uid > 20_000 && uid <= 30_000
/** For a question to an agent outside every project: it needs the team's sign-in, which people's own accounts
 *  don't have. No project gets this number. */
export const QUESTIONS_ACCOUNT = 59_999

type Launch = { file: string; args: string[]; env: Record<string, string> }

export const personFolder = (uid: number | string): string => join(PEOPLE_ROOT, String(uid))
export const personHome = (uid: number | string): string => join(personFolder(uid), 'home')
export const personTmp = (uid: number | string): string => join(personFolder(uid), 'tmp')

/** The same launch, as the person it is for. Refuses when nobody is named: never the server's account. */
export async function launchAsPerson(launch: Launch): Promise<Launch> {
  return (await personLauncher())(launch)
}

/** The same for starts that can't wait: asked for beforehand, it changes each launch at once. */
export async function personLauncher(): Promise<(launch: Launch) => Launch> {
  if (!areTeamAccountsEnabled()) {
    return isTeamModeEnabled()
      ? (launch) => ({ ...launch, env: withoutProviderKeys(launch.env) })
      : (launch) => launch
  }
  // This process's own setting: a client can set the launch's, and everyone runs these tools.
  const userDataPath = process.env.ORCA_USER_DATA_PATH ?? ''
  if (userDataPath) {
    await publishServerTools(userDataPath, SERVER_HOME, PEOPLE_TOOLS)
  }
  return (launch) => personLaunch(launch, userDataPath)
}

/** A tool's path as people reach it, for commands that are typed into a person's shell. */
export const peopleToolPath = (
  path: string,
  userDataPath = process.env.ORCA_USER_DATA_PATH
): string =>
  userDataPath && areTeamAccountsEnabled()
    ? withPublishedTools(path, userDataPath, PEOPLE_TOOLS)
    : path

export function personLaunch(launch: Launch, userDataPath: string): Launch {
  const uid = launch.env[TEAM_ACCOUNT_ENV]
  if (!uid || !/^[2-5]\d{4}$/.test(uid)) {
    throw new Error('This could not be started: the server does not know whose account to use.')
  }
  const published = (text: string): string =>
    userDataPath ? withPublishedTools(text, userDataPath, PEOPLE_TOOLS) : text
  const own = [launch.file, ...launch.args].map((arg) =>
    withPersonHookFile(published(arg), personHome(uid), userDataPath)
  )
  return {
    file: ORCA_AS,
    args: [uid, '--', ...viewFor(uid, () => readFolderAccounts()?.views), ...own],
    env: Object.fromEntries(
      Object.entries(personEnv(launch.env, uid, userDataPath)).map(([key, value]) => [
        key,
        published(value)
      ])
    )
  }
}

/** The team's subscriptions are for chats only. A key of someone's own stays. */
const withoutProviderKeys = (env: Record<string, string>): Record<string, string> =>
  Object.fromEntries(
    Object.entries(env).filter(
      ([key, value]) => !TEAM_PROVIDER_ENV_KEYS.has(key) || value !== process.env[key]
    )
  )

function personEnv(
  env: Record<string, string>,
  uid: string,
  userDataPath: string
): Record<string, string> {
  const isProject = isProjectAccount(Number(uid))
  const own: Record<string, string> = {}
  for (const [key, value] of Object.entries(isProject ? env : withoutProviderKeys(env))) {
    if (!key.startsWith('ORCA_TEAM_') || KEPT_TEAM_KEYS.has(key)) {
      own[key] = value
    }
  }
  // The server's own gh setup is closed to people; theirs is in their home. A chat's is made for it.
  if (!isProject || !own.GH_CONFIG_DIR?.startsWith(`${PEOPLE_ROOT}/`)) {
    delete own.GH_CONFIG_DIR
  }
  if (isProject) {
    Object.assign(own, NO_TOKENS)
    // They would hide the name in the chat's Git settings, which follows its last writer.
    for (const key of FIXED_GIT_NAME) {
      delete own[key]
    }
  }
  const home = personHome(uid)
  for (const key of HOME_KEYS) {
    if (own[key]) {
      own[key] = own[key]
        .split(':')
        .map((path) =>
          path === SERVER_HOME || path.startsWith(`${SERVER_HOME}/.`)
            ? home + path.slice(SERVER_HOME.length)
            : path
        )
        .join(':')
    }
  }
  // Orca keeps history per project in its own data folder; a person's is in their home.
  for (const key of ['HISTFILE', 'ORCA_HISTFILE']) {
    const minted = /\/terminal-history\/([0-9a-f]{16})\/(\w+)$/.exec(own[key] ?? '')
    if (minted) {
      own[key] = join(home, '.orca', 'terminal-history', `${minted[1]}-${minted[2]}`)
    }
  }
  // Renewed by whichever chat's Claude needs it, and used by all.
  own.CLAUDE_SECURESTORAGE_CONFIG_DIR = join(SHARED_SIGN_INS, 'claude')
  applyAddedAccounts(own, home, userDataPath, isProject)
  if (!isProject) {
    delete own.CLAUDE_SECURESTORAGE_CONFIG_DIR
  }
  const name = `p${uid}`
  return { ...own, HOME: home, USER: name, LOGNAME: name, TMPDIR: personTmp(uid) }
}
