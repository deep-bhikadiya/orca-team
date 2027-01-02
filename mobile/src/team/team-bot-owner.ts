// Orca Team: whose bot or group of bots it is, in the same words as on the desktop.
import { otherTeamBotOwner, type TeamBotOwner } from '../../../src/shared/team/team-bots'
import type { Translate } from '../i18n/mobile-i18n'

/** What a list's row needs to show it; `hostKey` is the `hostBotsKey` of the bot's server. */
export type TeamBotMark = { owner: TeamBotOwner; hostKey: string; group: boolean }

export function teamBotMark(
  listed: object,
  hostKey: string | undefined,
  group = false
): { team?: TeamBotMark } {
  const owner = otherTeamBotOwner(listed)
  return owner && hostKey ? { team: { owner, hostKey, group } } : {}
}

export function teamBotOwnerLine(t: Translate, owner: TeamBotOwner, group = false): string {
  const { displayName: name } = owner
  return group
    ? t('team.bots.ownersGroup', "{{name}}'s group", { name })
    : t('team.bots.ownersBot', "{{name}}'s bot", { name })
}

const isStopped = (owner: TeamBotOwner | null): boolean =>
  owner !== null && owner.status !== 'active'

/** Whether a bot stands still until its person can use the server again. Nobody can turn it on before. */
export const isTeamBotStopped = (bot: object): boolean => isStopped(otherTeamBotOwner(bot))

/** Null while they can use the server. */
export function teamBotStoppedLine(
  t: Translate,
  owner: TeamBotOwner,
  group = false
): string | null {
  if (!isStopped(owner)) {
    return null
  }
  const { displayName: name } = owner
  return group
    ? t(
        'team.bots.groupStopped',
        "This group has stopped because {{name}} can't use this server anymore.",
        { name }
      )
    : t(
        'team.bots.botStopped',
        "This bot has stopped because {{name}} can't use this server anymore.",
        { name }
      )
}

/** What a row to pick a bot from says beside its name: whose it is, then `details`. */
export function teamBotDetail(
  t: Translate,
  bot: object,
  ...details: (string | undefined)[]
): string | undefined {
  const owner = otherTeamBotOwner(bot)
  return [owner && teamBotOwnerLine(t, owner), ...details].filter(Boolean).join(' · ') || undefined
}
