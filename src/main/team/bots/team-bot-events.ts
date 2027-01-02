// Orca Team: what a member's app hears of bots beside the answers about them: live events, and the bot a workspace says
// it belongs to. Only their own bots and groups are in it.
import type { Bot } from '#shared/bot-types'
import {
  addBotChange,
  botChangeNotice,
  pendingBotChanges,
  type BotNeedsYouCounts
} from '#shared/bots/core/bot-change-scope'
import type { RuntimeClientEvent } from '#shared/remote-runtime/session-graph/runtime-client-events'
import { botGroupRuntimes } from '../../bots/groups/bot-group-runtime-registry'
import type { OrcaRuntimeService } from '../../runtime/orca-runtime'
import { botHomeProject } from './team-bot-people'

type Row = Record<string, unknown>
const isRow = (value: unknown): value is Row =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

type Has = (project: string | undefined) => boolean
type BotsChanged = Extract<RuntimeClientEvent, { type: 'botsChanged' }>
type AgentListChanged = Extract<RuntimeClientEvent, { type: 'agentListChanged' }>
/** By id, whether it is theirs. One that is gone isn't in here. */
type Owned = ReadonlyMap<string, boolean>

const owned = (all: readonly { id: string; folderWorkspaceId: string }[], has: Has): Owned =>
  new Map(all.map((one) => [one.id, has(botHomeProject(one))]))

const namesBots = (event: Row): event is BotsChanged | AgentListChanged =>
  event.type === 'botsChanged' || event.type === 'agentListChanged'

/** A live event for this member; null for one about other people's bots alone. */
export function narrowBotEvent(
  event: Row | null,
  runtime: OrcaRuntimeService,
  has: Has
): Row | null {
  if (!event || !namesBots(event)) {
    return event
  }
  const bots = owned(runtime.parts.bots.records.list(), has)
  if (event.type === 'botsChanged') {
    const groups = owned(botGroupRuntimes.get(runtime)?.ownershipGroupRefs() ?? [], has)
    return ownBotsChanged(event, bots, groups)
  }
  return event.botIds ? { ...event, botIds: event.botIds.filter((id) => bots.get(id)) } : event
}

/** The ids that are theirs; undefined for a change of all of them, null for one of other people's only. Whose one was
 *  that is gone, nobody can tell: the change is then told without saying of which. */
function theirs(ids: readonly string[] | undefined, known: Owned): string[] | undefined | null {
  if (!ids || ids.some((id) => !known.has(id))) {
    return undefined
  }
  const own = ids.filter((id) => known.get(id))
  return own.length > 0 ? own : null
}

function ownBotsChanged(event: BotsChanged, bots: Owned, groups: Owned): BotsChanged | null {
  const { kinds, kindBots, itemUids, needsYou } = event
  const own = pendingBotChanges()
  for (const kind of kinds?.length ? kinds : [undefined]) {
    const botIds = theirs(kind && kindBots ? kindBots[kind] : event.botIds, bots)
    const groupIds = kind === 'groups' ? theirs(event.groupIds, groups) : undefined
    if (botIds !== null && groupIds !== null) {
      addBotChange(own, {
        ...(kind ? { kinds: [kind] } : {}),
        ...(botIds ? { botIds } : {}),
        ...(groupIds ? { groupIds } : {}),
        ...(itemUids ? { itemUids } : {})
      })
    }
  }
  if (own.kinds.size === 0) {
    return null
  }
  return {
    type: 'botsChanged',
    ...botChangeNotice(own),
    ...(needsYou && own.kinds.has('items') ? { needsYou: ownCounts(needsYou, bots) } : {})
  }
}

function ownCounts(
  { counts, othersLast, ...rest }: BotNeedsYouCounts,
  bots: Owned
): BotNeedsYouCounts {
  const own = (numbers: Readonly<Record<string, number>>): Record<string, number> =>
    Object.fromEntries(Object.entries(numbers).filter(([id]) => bots.get(id)))
  return { ...rest, counts: own(counts), ...(othersLast ? { othersLast: own(othersLast) } : {}) }
}

const WORKSPACES = ['worktrees', 'worktree', 'folderWorkspaces', 'folderWorkspace'] as const

/** An answer with workspaces in it. One that someone else's bot works in is a workspace like any other. */
export function withoutOthersBots(answer: Row, runtime: OrcaRuntimeService, has: Has): Row {
  let own: readonly Bot[] | undefined
  const strip = (row: unknown): unknown => {
    if (!isRow(row) || (row.bot === undefined && row.botOwner === undefined)) {
      return row
    }
    const { bot, botOwner, ...rest } = row
    own ??= runtime.parts.bots.records.list().filter((one) => has(botHomeProject(one)))
    return {
      ...rest,
      ...(own.some(({ name }) => name === bot) ? { bot } : {}),
      ...(isRow(botOwner) && own.some(({ id }) => id === botOwner.botId) ? { botOwner } : {})
    }
  }
  const found = WORKSPACES.filter((field) => field in answer)
  return found.length === 0
    ? answer
    : {
        ...answer,
        ...Object.fromEntries(
          found.map((field) => {
            const value = answer[field]
            return [field, Array.isArray(value) ? value.map(strip) : strip(value)]
          })
        )
      }
}
