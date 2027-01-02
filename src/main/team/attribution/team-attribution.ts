// Orca Team: terminals and agents started for a person carry who they are, so git commits, `gh` and
// audit entries name that person instead of the server's account.
import { AsyncLocalStorage } from 'node:async_hooks'
import {
  getActiveRpcAgentSessionId,
  getActiveRpcCaller,
  getActiveRpcTerminalHandle
} from '../../runtime/rpc/callers/active-call'
import {
  isAgentRpcCaller,
  type RpcCallerIdentity
} from '../../runtime/rpc/callers/rpc-caller-identity'
import { areTeamAccountsEnabled } from '../accounts/account-launch'
import { folderPackageStore } from '../accounts/package-stores'
import { projectChatEnv } from '../accounts/project-chats'
import { BOT_STOPPED } from '../bots/team-bot-people'
import {
  activeTeamDirectory,
  loadedTeamDirectory,
  type TeamDirectory,
  type TeamDirectoryUser
} from '../authz/team-directory'
import {
  isSomeonesPane,
  personOfPane,
  personStartingIn,
  type TeamPane
} from '../authz/team-pane-person'
import { projectOfWorktree } from '../authz/team-project-ids'

export function teamPersonForCaller(
  directory: TeamDirectory,
  caller: RpcCallerIdentity | undefined
): TeamDirectoryUser | undefined {
  if (caller?.kind !== 'paired-device') {
    const home = botActing()
    // This host's own windows and CLI belong to the owner, and what a bot runs to the bot's person.
    return home ? activeBotPerson(directory, home) : directory.owner()
  }
  const principal = directory.principalForDevice(caller.deviceId)
  if (principal.kind === 'owner-pairing') {
    return directory.owner()
  }
  return principal.kind === 'member' && principal.status === 'active'
    ? directory.user(principal.userId)
    : undefined
}

export function teamAttributionEnv(person: TeamDirectoryUser): Record<string, string> {
  const name = person.gitName?.trim() || person.displayName
  const email = person.gitEmail?.trim() || person.email
  return {
    ORCA_TEAM_USER_ID: person.id,
    ORCA_TEAM_USER_EMAIL: person.email,
    ORCA_TEAM_USER_NAME: person.displayName,
    GIT_AUTHOR_NAME: name,
    GIT_AUTHOR_EMAIL: email,
    GIT_COMMITTER_NAME: name,
    GIT_COMMITTER_EMAIL: email
  }
}

const acting = new AsyncLocalStorage<{
  userId?: string
  /** The home of the bot whose command is running. */
  botHome?: string
  automation?: true
  /** Whoever opened the person's saved pane; null when the server did, or someone who may not use it. */
  openedBy?: string | null
}>()

/** Runs work nobody is calling for right now, such as a scheduled run, as the person it belongs to. */
export function runAsTeamPerson<T>(userId: string, run: () => T): T {
  return acting.run({ userId }, run)
}

/** The same for an automation. One without a person still counts as whoever pressed Run, except for
 *  what it writes. */
export function runAsAutomation<T>(userId: string | undefined, run: () => T): T {
  return acting.run({ ...(userId ? { userId } : {}), automation: true }, run)
}

/** The same for a saved pane that starts again as its person. The activity log says what people did: whoever
 *  opened it, but not someone who may not use it and only got what was saved there. */
export function runForPanePerson<T>(userId: string, openedBy: string | null, run: () => T): T {
  return acting.run({ userId, openedBy }, run)
}

/** Runs a command of a bot as its person. */
export function runAsBot<T>(botHome: string, run: () => T): T {
  return acting.run({ botHome }, run)
}

export const botActing = (): string | undefined => acting.getStore()?.botHome

function activeBotPerson(directory: TeamDirectory, home: string): TeamDirectoryUser | undefined {
  const person = directory.botPerson(home)
  return person?.status === 'active' ? person : undefined
}

/** A terminal runs under its person's own account, with their files and sign-ins. A bot does what others wrote in what
 *  it reads, so it gets none. */
function refuseTerminalOfBot(): void {
  if (botActing() && areTeamAccountsEnabled()) {
    throw new Error(
      "A bot can't open terminals on this server. Start a chat in the project instead."
    )
  }
}

/** Whether an automation is doing this work, with or without a person. */
export const isAutomationActing = (): boolean => acting.getStore()?.automation === true

/** The person this code runs for. With people's own accounts on, work with no caller has nobody. */
export function currentTeamPerson(directory: TeamDirectory): TeamDirectoryUser | undefined {
  const { userId: actor, botHome } = acting.getStore() ?? {}
  if (actor !== undefined) {
    return activeUser(directory, actor)
  }
  if (botHome) {
    return activeBotPerson(directory, botHome)
  }
  const caller = getActiveRpcCaller()
  // An `orca` command counts as the person whose terminal or chat it ran in. That is its own word, so
  // where people have accounts, and with them their own GitHub, such a command stands for nobody.
  const from = getActiveRpcAgentSessionId() ?? getActiveRpcTerminalHandle()
  if (areTeamAccountsEnabled()) {
    return caller && !from ? teamPersonForCaller(directory, caller) : undefined
  }
  const starter = from
    ? (directory.personOfBotChat(from) ?? directory.terminalOwner(from))
    : undefined
  return starter ? activeUser(directory, starter.id) : teamPersonForCaller(directory, caller)
}

/** Whose words the running call carries, and so whose GitHub a chat uses. A chat takes messages from several
 *  people, so what its agent writes is nobody's. An `orca` command only says which terminal it ran in, and
 *  the server's socket can't prove it: with accounts on it is nobody's, else its terminal's person's. */
export function teamPersonWriting(directory: TeamDirectory): TeamDirectoryUser | undefined {
  if (botActing()) {
    return currentTeamPerson(directory)
  }
  if (!hasPersonActing() && getActiveRpcAgentSessionId() !== undefined) {
    return undefined
  }
  if (hasPersonActing() || getActiveRpcCaller()?.kind !== 'local-cli') {
    return currentTeamPerson(directory)
  }
  if (areTeamAccountsEnabled()) {
    return undefined
  }
  const terminal = getActiveRpcTerminalHandle()
  const person = terminal ? directory.terminalOwner(terminal) : undefined
  return person && activeUser(directory, person.id)
}

/** Whether a program sends this, such as `orca` in a terminal, and not a person or an automation. */
export const isProgramWriting = (): boolean =>
  acting.getStore() === undefined && isAgentRpcCaller(getActiveRpcCaller())

function activeUser(directory: TeamDirectory, userId: string): TeamDirectoryUser | undefined {
  const user = directory.user(userId)
  return user?.status === 'active' ? user : undefined
}

let extraEnvFor: ((person: TeamDirectoryUser) => Record<string, string> | null) | null = null

/** Team mode adds each person's own GitHub environment (token, or a refusal) to their sessions. */
export function setTeamSessionEnv(
  next: ((person: TeamDirectoryUser) => Record<string, string> | null) | null
): void {
  extraEnvFor = next
}

/** What a program running for this person needs to act as them. */
export function teamPersonEnv(person: TeamDirectoryUser): Record<string, string> {
  return { ...extraEnvFor?.(person), ...teamAttributionEnv(person) }
}

export type TeamStart = {
  /** Undefined for a start that Orca gave no handle. */
  handle: string | undefined
  /** The pane it runs in, for one that is this person's from now on. */
  leafId?: string
  projectId?: string
  /** Whoever started it for them, or null when nobody did. Without it they did themselves. */
  askedBy?: string | null
}

/** Names a pane where nothing has started yet, in place of its terminal. */
const waitingPane = (leafId: string): string => `pane:${leafId}`

let recordStart: ((person: TeamDirectoryUser, start: TeamStart) => void) | null = null

/** Team mode records each terminal or agent start in the audit log. */
export function setTeamStartRecorder(
  next: ((person: TeamDirectoryUser, start: TeamStart) => void) | null
): void {
  recordStart = next
}

/** Spawn arguments with the calling person's identity added last, so a client cannot claim another's. A pane
 *  that is somebody's stays theirs. */
export function withTeamAttribution<
  T extends TeamPane & {
    env?: Record<string, string>
    cwd?: string
    connectionId?: string | null
  }
>(args: T): T {
  const directory = activeTeamDirectory()
  if (!directory) {
    return args
  }
  refuseTerminalOfBot()
  const caller = currentTeamPerson(directory)
  if (!caller) {
    refuseWithoutPerson()
    return args
  }
  const { openedBy = caller.id } = acting.getStore() ?? {}
  // A saved tab without a person that the server starts by itself is left to whoever opens it.
  const isSomeones = isSomeoneActing() || personOfPane(directory, args) !== undefined
  refuseWithoutItsPerson(directory, args)
  const person = personStartingIn(directory, caller, args)
  recordStart?.(person, {
    handle: args.preAllocatedHandle,
    leafId: isSomeones ? args.leafId : undefined,
    projectId: projectOfWorktree(args.worktreeId),
    askedBy: openedBy
  })
  return {
    ...args,
    env: {
      ...(args.connectionId ? {} : folderPackageStore(args.cwd)),
      ...args.env,
      ...teamPersonEnv(person)
    }
  }
}

/** The server doesn't start by itself what was someone's who can't work there any more: it would be the owner's. */
export function refuseWithoutItsPerson(directory: TeamDirectory, pane: TeamPane): void {
  if (!isSomeoneActing() && !personOfPane(directory, pane) && isSomeonesPane(directory, pane)) {
    throw new Error("This tab's person can't work here any more. It starts when an admin opens it.")
  }
}

/** Notes a pane as the caller's before anything has started in it: they chose what will. */
export function notePaneMaker(leafId: string, projectId: string | undefined): void {
  const directory = activeTeamDirectory()
  refuseTerminalOfBot()
  const maker = directory && currentTeamPerson(directory)
  if (maker) {
    recordStart?.(maker, { handle: waitingPane(leafId), leafId, projectId, askedBy: null })
  } else if (directory) {
    refuseWithoutPerson()
  }
}

/** Notes who started a chat as it is made, so nobody sees it as nobody's until its first message. */
export function noteTeamChatStarter(sessionId: string): void {
  const directory = activeTeamDirectory()
  // One that another chat's agent makes shows that chat's starter. It only shows them: their GitHub is not
  // used for it, see `recordTeamStarts`.
  const parent = getActiveRpcAgentSessionId()
  if (!directory || directory.terminalOwner(sessionId)) {
    return
  }
  const caller = isSomeoneActing() ? currentTeamPerson(directory) : undefined
  const botPerson = directory.personOfBotChat(sessionId)
  if (botPerson) {
    // Whoever opens or wakes it, a bot's chat is its person's.
    recordStart?.(botPerson, { handle: sessionId, askedBy: caller?.id ?? null })
    return
  }
  const person = isSomeoneActing()
    ? (caller ?? (parent ? directory.terminalOwner(parent) : undefined))
    : undefined
  if (person) {
    recordStart?.(person, { handle: sessionId })
  }
}

/** Whether this work belongs to a person set for it, whoever is calling. */
export const hasPersonActing = (): boolean => acting.getStore()?.userId !== undefined

export const isSomeoneActing = (): boolean =>
  hasPersonActing() || getActiveRpcCaller() !== undefined

function refuseWithoutPerson(): void {
  if (areTeamAccountsEnabled()) {
    throw new Error('Only a signed-in person can start this here.')
  }
}

/** What a chat's agent runs with: with accounts on its project's account, else the identity of the person
 *  who started the chat, whoever wakes it later. */
export async function teamChatEnv(sessionId: string): Promise<Record<string, string>> {
  // The server goes on with chats by itself when it starts, before it knows its team.
  const directory = await loadedTeamDirectory()
  if (!directory) {
    return {}
  }
  const botPerson = directory.personOfBotChat(sessionId)
  if (botPerson && botPerson.status !== 'active') {
    throw new Error(BOT_STOPPED)
  }
  if (areTeamAccountsEnabled() || botPerson) {
    noteTeamChatStarter(sessionId)
  }
  if (areTeamAccountsEnabled()) {
    return projectChatEnv(sessionId)
  }
  if (botPerson) {
    return teamPersonEnv(botPerson)
  }
  const starter = directory.terminalOwner(sessionId)
  const known = starter ? activeUser(directory, starter.id) : undefined
  // A new chat belongs to whoever is starting it. One whose starter lost access starts for nobody.
  const person = known ?? (!starter && isSomeoneActing() ? currentTeamPerson(directory) : undefined)
  if (!person) {
    return {}
  }
  if (!starter) {
    recordStart?.(person, { handle: sessionId })
  }
  return teamPersonEnv(person)
}
