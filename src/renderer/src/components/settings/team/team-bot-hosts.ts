// Orca Team: the computers where New bot can't put a bot for a member, because the team server refuses it from them.
import type { Translate } from '@/i18n/use-translate'
import { botHostTarget } from '@/lib/bot-hosts'
import { useTeamMemberHosts } from '@/runtime/team/team-admins-only'
import type { BotCreateHost, BotCreateHostChoice } from '@/components/bots/create/bot-create-hosts'
import {
  LOCAL_EXECUTION_HOST_ID,
  type ExecutionHostId
} from '#shared/execution-host/execution-host'

/** `team-link`: made there from a shared link. `team-offer`: a bot's offer, taken from its server to another computer. */
export type TeamBotHostBlock = 'team-link' | 'team-offer'

export const teamBotHostBlockedHint = (block: TeamBotHostBlock, t: Translate): string =>
  block === 'team-link'
    ? t('team.bots.fromLinkAdminsOnly', 'Only team admins can make a bot from a shared link.')
    : t('team.bots.offerAdminsOnly', 'Only team admins can make this bot on another computer.')

/** `choice` with those computers as not available. `offeredOn` is the computer of the bot whose offer it is. */
export function useTeamBotHostChoice(
  choice: BotCreateHostChoice,
  fromLink: boolean,
  offeredOn?: ExecutionHostId
): BotCreateHostChoice {
  const isMemberOn = useTeamMemberHosts()
  // A browser has only its own server, so an offer can't leave it.
  const offerStays =
    offeredOn !== undefined &&
    offeredOn !== LOCAL_EXECUTION_HOST_ID &&
    isMemberOn(botHostTarget(offeredOn))
  if (!fromLink && !offerStays) {
    return choice
  }
  const limited = (host: BotCreateHost): BotCreateHost => {
    if (host.blocked) {
      return host
    }
    if (fromLink && isMemberOn(botHostTarget(host.hostId))) {
      return { ...host, blocked: 'team-link' }
    }
    return offerStays && host.hostId !== offeredOn ? { ...host, blocked: 'team-offer' } : host
  }
  const hosts = choice.hosts.map(limited)
  const host = limited(choice.host)
  // A link starts on this computer when the usual one is the team server.
  const own =
    host.blocked === 'team-link' && !choice.dirty
      ? hosts.find((entry) => entry.own && !entry.blocked)
      : undefined
  return { ...choice, hosts, host: own ?? host, ...(own ? { otherAccount: null } : {}) }
}
