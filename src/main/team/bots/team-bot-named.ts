// Orca Team: whose bots, groups of bots, items and chats a call is about, wherever its params name them.
import { botOfAddress, parseBotAddress } from '#shared/bot-roster'
import { parseOrcaSessionAddress } from '#shared/agent-session/identity/orca-session-address'
import type { BotGroup } from '#shared/bots/groups/bot-group'
import type { Bot } from '#shared/bot-types'
import { discoverStoredBotGroups } from '../../bots/groups/bot-group-runtime-registry'
import type { OrcaRuntimeService } from '../../runtime/orca-runtime'
import { activeTeamDirectory } from '../authz/team-directory'
import { namesOtherProject, type Reach } from '../authz/team-named-projects'
import { projectOfWorkspaceKey, projectOfWorktree } from '../authz/team-project-ids'
import { hasWholeProject } from './team-bot-launch'
import { botHomeProject } from './team-bot-people'

type Row = Record<string, unknown>
const isRow = (value: unknown): value is Row => typeof value === 'object' && value !== null
const MAX_DEPTH = 6

export type NamedOfBots = {
  /** By id; `names` by id or name, as `orca bot` takes them. */
  bots: string[]
  names: string[]
  groups: string[]
  items: string[]
  chats: string[]
  workspaces: string[]
  projects: string[]
  homes: string[]
}

type Kind = keyof NamedOfBots

/** Read in every call: these fields mean a bot wherever they are. */
const ANYWHERE: Readonly<Record<string, Kind>> = {
  botId: 'bots',
  botIds: 'bots',
  answerForBot: 'bots',
  botHomeKey: 'homes',
  botGroupId: 'groups'
}

const IN_BOT_CALLS: Readonly<Record<string, Kind>> = {
  ...ANYWHERE,
  bot: 'names',
  forBot: 'names',
  to: 'names',
  groupId: 'groups',
  item: 'items',
  items: 'items',
  chat: 'chats',
  chatId: 'chats',
  chatIds: 'chats',
  callerSessionId: 'chats',
  replacedSessionId: 'chats',
  nextSessionId: 'chats',
  projectId: 'projects',
  skillProjects: 'projects'
}

/** `origin` is `bot-item:<number>` there: the item a worker is started for. */
const IN_ORCHESTRATION: Readonly<Record<string, Kind>> = {
  ...ANYWHERE,
  item: 'items',
  origin: 'items'
}

/** Lists of workspaces that a bot is to take over, each by its id. */
const HANDED = new Set(['handOff', 'worktrees', 'workspace'])

export function namedOfBots(method: string, params: unknown): NamedOfBots {
  const named: NamedOfBots = {
    bots: [],
    names: [],
    groups: [],
    items: [],
    chats: [],
    workspaces: [],
    projects: [],
    homes: []
  }
  const kinds = method.startsWith('bots.')
    ? IN_BOT_CALLS
    : method.startsWith('orchestration.')
      ? IN_ORCHESTRATION
      : ANYWHERE
  const walk = (value: unknown, depth: number, around = ''): void => {
    if (!isRow(value) || depth > MAX_DEPTH) {
      return
    }
    for (const [field, entry] of Object.entries(value)) {
      const kind = field === 'id' && HANDED.has(around) ? 'workspaces' : kinds[field]
      for (const item of Array.isArray(entry) ? entry : [entry]) {
        if (typeof item !== 'string') {
          walk(item, depth + 1, field)
        } else if (kind && item) {
          named[kind].push(item)
        }
      }
    }
  }
  walk(params, 0)
  return named
}

export async function botGroupsOf(runtime: OrcaRuntimeService): Promise<BotGroup[]> {
  return (await discoverStoredBotGroups(runtime))?.store.list() ?? []
}

const chatIn = (address: string): string =>
  parseOrcaSessionAddress(address) ?? address.replace(/^chat:/, '')

/** What the call names that is not this person's: a word for the refusal, or null. An id this server doesn't know is
 *  left to the call, which reports it as missing. For a name it would answer with those of all bots. */
export async function namesOthersBots(
  named: NamedOfBots,
  runtime: OrcaRuntimeService,
  member: Reach
): Promise<'bot' | 'group' | 'item' | 'chat' | 'project' | null> {
  const { has } = member
  const records = runtime.parts.bots?.records.list() ?? []
  const isOthers = (bot: Bot | null | undefined): boolean =>
    bot !== null && bot !== undefined && !has(botHomeProject(bot))
  if (
    named.bots.some((id) => isOthers(records.find((bot) => bot.id === id))) ||
    named.names.some((address) => {
      const name = parseBotAddress(address) ?? address.trim()
      const bot = botOfAddress(records, name)
      return bot ? isOthers(bot) : !/^(?:me|owner)$/i.test(name)
    }) ||
    named.homes.some((home) => activeTeamDirectory()?.isBotHome(home) && !has(home))
  ) {
    return 'bot'
  }
  if (named.groups.length > 0) {
    const groups = await botGroupsOf(runtime)
    if (groups.some((group) => named.groups.includes(group.id) && !has(botHomeProject(group)))) {
      return 'group'
    }
  }
  for (const ref of new Set(named.items)) {
    const store = runtime.parts.bots.botItems.store()
    const key = ref.replace(/^bot-item:/, '').trim()
    const item = await (/^\d+$/.test(key) ? store.byNumber(Number(key)) : store.get(key))
    if (item && !records.some((bot) => bot.id === item.ownerBotId && !isOthers(bot))) {
      return 'item'
    }
  }
  if (
    named.workspaces.some((id) => {
      const project = projectOfWorkspaceKey(id) ?? projectOfWorktree(id)
      return !has(project)
    }) ||
    named.projects.some(
      (project) =>
        !has(project) && !hasWholeProject(project, has, runtime.parts.host.store ?? undefined)
    )
  ) {
    return 'project'
  }
  const chats = {
    projects: [],
    selectors: [],
    chats: named.chats.map(chatIn),
    pages: [],
    agents: []
  }
  return (await namesOtherProject(chats, runtime, member)) ? 'chat' : null
}
