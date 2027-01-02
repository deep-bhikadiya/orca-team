// Orca Team: what a member may do with bots. They make their own, and use and change only those.
import { BotWorkChoicesEditSchema } from '#shared/bots/settings/bot-work-choices'
import type { Bot } from '#shared/bot-types'
import type { BotGroup } from '#shared/bots/groups/bot-group'
import { parseBotToolPaste } from '#shared/bot-tool-paste'
import { botToolRelay } from '../../bots/tool-relay/bot-tool-relay'
import type { OrcaRuntimeService } from '../../runtime/orca-runtime'
import type { RpcMethod, RpcStreamingMethod } from '../../runtime/rpc/core'
import { TeamAdminError } from '../admin/team-admin-service'
import { checkingFirst, withAnswer } from '../authz/team-first-checks'
import { activeTeamDirectory } from '../authz/team-directory'
import { projectOfChat, type Reach } from '../authz/team-named-projects'
import { BOT_CALLS } from './team-bot-call-rules'
import { onlyOwnBots, withBotOwners } from './team-bot-lists'
import { botGroupsOf, namedOfBots, namesOthersBots, type NamedOfBots } from './team-bot-named'
import { BOT_STOPPED, botHomeProject, isBotStopped, personOfBot } from './team-bot-people'
import { withReadMarks } from './team-bot-read-marks'

type Row = Record<string, unknown>
const isRow = (value: unknown): value is Row =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const row = (value: unknown): Row => (isRow(value) ? value : {})
const list = (text: string): string[] => text.split(/\s+/).filter(Boolean)

/** What a member may change of their bot. Who can reach it in the chat apps the server is connected to, and as whom,
 *  is for the owner and admins. */
const OWN_SETTINGS: ReadonlySet<string> = new Set([
  ...list(`name agent setupEdit avatar lookAtEpoch lookAtRevision avatarColor avatarOutfit paused sidebarOrder
    permissionMode launch notifications skillProjects projectId projectSecretGrants lookAround tidyUp offerAnswer
    itemsStale`),
  ...Object.keys(BotWorkChoicesEditSchema.shape)
])

const ADMINS_CONNECT =
  'Only the owner and admins can connect a bot to Slack, GitHub and other services, or change who can ask it there.'
const COMMAND_TOOL =
  'Only the owner and admins can add a tool that runs a command. You can add one that has a web address.'
const NOT_THEIRS = {
  bot: "This bot is gone, or it isn't yours.",
  group: "This group is gone, or it isn't yours.",
  item: "This item is gone, or it isn't one of your bots'.",
  chat: "This chat is gone, or it isn't one of yours.",
  project: 'You do not have access to that project. Ask a team admin to add you.'
}

const refused = (message: string): TeamAdminError => new TeamAdminError('forbidden', message)

function refuseParams(method: string, params: Row): void {
  if (
    method === 'bots.update' &&
    Object.entries(row(params.updates)).some(
      ([field, value]) => value !== undefined && !OWN_SETTINGS.has(field)
    )
  ) {
    throw refused(ADMINS_CONNECT)
  }
  if (method === 'bots.create' && params.fromShare !== undefined) {
    throw refused('Only the owner and admins can make a bot from a shared link.')
  }
  if (
    (method === 'bots.takeOver' && row(row(params.takeOver).workspace).environment !== undefined) ||
    (method === 'bots.createOffer' && params.on !== undefined) ||
    (Array.isArray(params.remoteBots) && params.remoteBots.length > 0)
  ) {
    throw refused('Only the owner and admins can use other servers through this one.')
  }
  if (method === 'bots.tools.add' || method === 'bots.tools.update') {
    const { config, source } = params
    const tool = isRow(config) ? config : parseBotToolPaste(String(source), process.platform)
    if (!('url' in tool) || 'command' in tool) {
      throw refused(COMMAND_TOOL)
    }
  }
}

/** A card in a chat asks how the request it shows ended, so it is for those who have that chat. */
function chatOfRequest(messageId: unknown, runtime: OrcaRuntimeService): string[] {
  const db = runtime.parts.orchestration?.getExistingOrchestrationDbForReceipts()
  const sender = db?.inbox.getMessageById(String(messageId))?.from_handle
  return sender ? [sender] : []
}

type Member = Reach & {
  userId: string
  /** The home of the bot that makes the call itself, from one of its chats. */
  botHome?: string
}

const isNamed = ({ bots, names, groups, items, chats }: NamedOfBots): boolean =>
  bots.length + names.length + groups.length + items.length + chats.length > 0

async function checkOwn(
  method: string,
  params: Row,
  runtime: OrcaRuntimeService,
  member: Member
): Promise<void> {
  const named = namedOfBots(method, params)
  if (method === 'bots.request.outcome') {
    named.chats.push(...chatOfRequest(params.messageId, runtime))
  }
  if (method === 'bots.update') {
    // The app sends the whole list. What the bot already has stays in it when the person loses a project.
    const saved = runtime.parts.bots.records.list().find(({ id }) => id === params.botId)
    const known = [saved?.projectId, ...(saved?.skillProjects ?? [])]
    named.projects = named.projects.filter((project) => !known.includes(project))
  }
  const others = await namesOthersBots(named, runtime, member)
  if (others) {
    throw new TeamAdminError(others === 'project' ? 'forbidden' : 'not_found', NOT_THEIRS[others])
  }
  refuseParams(method, params)
}

/** An admin connects accounts to one bot. A call that doesn't say which bot it is for counts as the server owner's own,
 *  so from a bot's chat it has to name one of that person's. */
const USES_CONNECTED_ACCOUNTS = /^(?:connector|google)\.(?!readDownload$)/

function checkConnected(
  method: string,
  params: Row,
  runtime: OrcaRuntimeService,
  { has }: Member
): void {
  const { sessionId, callerSessionId, botToken, paneKey } = params
  const chats = [sessionId, callerSessionId].filter((chat) => typeof chat === 'string')
  const tokenBot = typeof botToken === 'string' ? botToolRelay.botOf(botToken) : null
  const bot = runtime.parts.bots.records.list().find(({ id }) => id === tokenBot)
  const isTheirs = method.startsWith('google.')
    ? bot !== undefined && has(botHomeProject(bot))
    : paneKey === undefined && chats.length > 0 && chats.every((chat) => has(projectOfChat(chat)))
  if (!isTheirs) {
    throw refused('A bot can only use the accounts it is connected with.')
  }
}

/** Why a member may not make this call as they do, or null. What is for admins is refused before. */
export function refusesBotCall(method: string, params: unknown, member: Member): string | null {
  const rule = BOT_CALLS.get(method)
  if (rule === 'chat') {
    return member.botHome ? null : 'Only a bot can do this, from its own chat.'
  }
  const { callerSessionId, sessionIds, ...rest } = row(params)
  const named = namedOfBots(method, member.botHome ? { ...rest, callerSessionId } : rest)
  return rule === 'own' && !isNamed(named) && !Array.isArray(sessionIds) ? 'Name the bot.' : null
}

async function ownIds(runtime: OrcaRuntimeService, { has }: Reach): Promise<Set<string>> {
  const own = [...runtime.parts.bots.records.list(), ...(await botGroupsOf(runtime))]
  return new Set(own.filter((one) => has(botHomeProject(one))).map(({ id }) => id))
}

/** The call as a member makes it: nothing in it is another person's bot, and nothing in its answer. */
export function withOwnBots<M extends RpcMethod | RpcStreamingMethod>(
  method: M,
  params: unknown,
  member: Member
): M {
  const named = namedOfBots(method.name, params)
  if (member.botHome && USES_CONNECTED_ACCOUNTS.test(method.name)) {
    return checkingFirst(method, async (asked, { runtime }) => {
      checkConnected(method.name, row(asked), runtime, member)
      await checkOwn(method.name, row(asked), runtime, member)
    })
  }
  const names = named.bots.length + named.homes.length + named.groups.length + named.items.length
  if (!BOT_CALLS.has(method.name) && names === 0) {
    return method
  }
  const checked = checkingFirst(method, (asked, { runtime }) =>
    checkOwn(method.name, row(asked), runtime, member)
  )
  if (method.name === 'bots.import.sources') {
    // It looks through the server's own home for bots of other apps.
    return withAnswer(checked, async () => ({ sources: [] }))
  }
  return BOT_CALLS.get(method.name) === 'lists'
    ? withAnswer(checked, async (run, asked, { runtime }) => {
        const own = await ownIds(runtime, member)
        const { botIds } = row(asked)
        return onlyOwnBots(
          await run(
            method.name === 'bots.roster'
              ? // Those of the servers this one is connected to are its owner's.
                { ...row(asked), allComputers: false }
              : method.name === 'bots.chats.own'
                ? { ...row(asked), botIds: Array.isArray(botIds) ? botIds : [...own] }
                : asked
          ),
          own
        )
      })
    : checked
}

/** For everyone on a team server: a group holds the bots of one person, every bot says whose it is, only that person
 *  clears its news, and a bot that has stopped can't be resumed. */
export function withTeamBots<M extends RpcMethod | RpcStreamingMethod>(
  method: M,
  viewer: string | undefined
): M {
  switch (method.name) {
    case 'agentSession.send':
      // Here its refusal reaches the sender. Later it is one more failed start of an agent.
      return checkingFirst(method, async (params) => refuseForStopped(row(row(params).envelope)))
    case 'bots.update':
      return withOwners(
        checkingFirst(method, async (params, { runtime }) =>
          keepPause(row(params), runtime.parts.bots.records.list())
        ),
        viewer
      )
    case 'bots.groups.create':
    case 'bots.groups.update':
      return withOwners(
        checkingFirst(method, (params, { runtime }) => checkGroup(row(params), runtime, viewer)),
        viewer
      )
    default:
      return method.name.startsWith('bots.')
        ? withOwners(withReadMarks(method, viewer), viewer)
        : withReadMarks(method, viewer)
  }
}

const withOwners = <M extends RpcMethod | RpcStreamingMethod>(
  method: M,
  viewer: string | undefined
): M => withAnswer(method, async (run, params) => withBotOwners(await run(params), viewer))

function refuseForStopped({ sessionId }: Row): void {
  const person = activeTeamDirectory()?.personOfBotChat(String(sessionId))
  if (person && person.status !== 'active') {
    throw refused(BOT_STOPPED)
  }
}

/** It shows as paused whatever is saved, and that has to stay as its person left it. */
function keepPause({ botId, updates }: Row, bots: readonly Bot[]): void {
  const bot = bots.find(({ id }) => id === botId)
  if (bot && row(updates).paused !== undefined && isBotStopped(bot)) {
    throw refused(BOT_STOPPED)
  }
}

async function checkGroup(
  { groupId, botIds }: Row,
  runtime: OrcaRuntimeService,
  viewer: string | undefined
): Promise<void> {
  if (!Array.isArray(botIds)) {
    return
  }
  const group: BotGroup | undefined =
    groupId === undefined
      ? undefined
      : (await botGroupsOf(runtime)).find(({ id }) => id === groupId)
  const person = group ? personOfBot(group)?.id : viewer
  const bots = runtime.parts.bots.records.list().filter(({ id }) => botIds.includes(id))
  if (bots.some((bot) => (personOfBot(bot)?.id ?? person) !== person)) {
    throw refused('A group can only hold the bots of one person.')
  }
}
