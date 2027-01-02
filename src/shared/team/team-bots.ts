// Orca Team: whose a bot is. The server adds `teamOwner` to every bot and group of bots that it lists, and never saves it.
import type { TeamAccessEnded } from './team-access'

export type TeamBotOwner = {
  id: string
  displayName: string
  isYou: boolean
  /** Their bots stand still while they can't use the server. */
  status: 'active' | Exclude<TeamAccessEnded, 'signed-out'>
}

const isRow = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null

/** Null without a team server, or from one that is older. */
export function teamBotOwner(listed: object): TeamBotOwner | null {
  const owner = 'teamOwner' in listed ? listed.teamOwner : undefined
  if (!isRow(owner) || typeof owner.id !== 'string' || typeof owner.displayName !== 'string') {
    return null
  }
  return {
    id: owner.id,
    displayName: owner.displayName,
    isYou: owner.isYou === true,
    status: owner.status === 'suspended' || owner.status === 'removed' ? owner.status : 'active'
  }
}

/** Null on your own, and without a team server. */
export function otherTeamBotOwner(listed: object): TeamBotOwner | null {
  const owner = teamBotOwner(listed)
  return owner?.isYou ? null : owner
}

/** The bots to pick for a group, which holds one person's: your own in a new one. Its members stay, whoever's they are,
 *  so that a save never drops one unseen. */
export function teamBotsForGroup<B extends { id: string }>(
  bots: readonly B[],
  group?: { members: readonly { botId: string }[] },
  isOnItsServer: (bot: B) => boolean = () => true
): readonly B[] {
  const person = group && teamBotOwner(group)?.id
  if (group && !person) {
    return bots
  }
  return bots.filter((bot) => {
    const owner = teamBotOwner(bot)
    return (
      !owner ||
      (group
        ? owner.id === person ||
          (isOnItsServer(bot) && group.members.some(({ botId }) => botId === bot.id))
        : owner.isYou)
    )
  })
}
