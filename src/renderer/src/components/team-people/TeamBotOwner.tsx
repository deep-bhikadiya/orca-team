// Orca Team: whose bot or group of bots it is. The owner and admins see everyone's; your own say nothing.
import React, { useMemo } from 'react'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import { botHostTarget } from '@/lib/bot-hosts'
import type { ExecutionHostId } from '#shared/execution-host/execution-host'
import type { Bot } from '#shared/bot-types'
import type { BotGroup } from '#shared/bots/groups/bot-group'
import {
  otherTeamBotOwner,
  teamBotOwner,
  teamBotsForGroup,
  type TeamBotOwner
} from '#shared/team/team-bots'
import { TeamFace } from './TeamFace'

/** A row of `bots.list` or `bots.groups.list`. */
type Listed = { hostId: ExecutionHostId }
type OwnerProps = { listed: Listed; group?: boolean }

/** The bots a group can take; without one, those a new group can. */
export const useBotsForTeamGroup = (bots: readonly Bot[], group?: BotGroup): readonly Bot[] =>
  useMemo(
    () => teamBotsForGroup(bots, group, ({ hostId }) => hostId === group?.hostId),
    [bots, group]
  )

function ownerLine(t: Translate, { displayName: name }: TeamBotOwner, group = false): string {
  return group
    ? t('team.bots.ownersGroup', "{{name}}'s group", { name })
    : t('team.bots.ownersBot', "{{name}}'s bot", { name })
}

const isStopped = (owner: TeamBotOwner | null): boolean =>
  owner !== null && owner.status !== 'active'

/** Whether a bot stands still until its person is let in again. Nobody can resume it before. */
export const isTeamBotStopped = (bot: object): boolean => isStopped(teamBotOwner(bot))

function stoppedLine(t: Translate, owner: TeamBotOwner, group = false): string | null {
  if (!isStopped(owner)) {
    return null
  }
  const name = owner.displayName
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

/** Why nobody can resume this bot, or null while they can. */
export function useTeamBotStoppedNote(bot: object): string | null {
  const t = useTranslate()
  const owner = teamBotOwner(bot)
  return owner && stoppedLine(t, owner)
}

/** A picker's second line: whose bot it is, then what it is for. */
export function teamBotPickDetail(
  t: Translate,
  bot: object,
  detail: string | null | undefined
): string | null {
  const owner = otherTeamBotOwner(bot)
  return [owner && ownerLine(t, owner), detail].filter(Boolean).join(' · ') || null
}

/** What a list says about a bot: whose it is, the agent it runs on, and whether it works. */
export function teamBotListDetail(
  t: Translate,
  listed: Listed,
  agent: string,
  state: string
): string {
  const owner = otherTeamBotOwner(listed)
  return [
    owner && ownerLine(t, owner),
    agent,
    isStopped(owner) ? t('team.bots.stopped', 'Stopped') : state
  ]
    .filter(Boolean)
    .join(' · ')
}

/** The person's face after the name, where a row has no room for words. */
export function TeamBotOwnerFace({ listed, group }: OwnerProps): React.JSX.Element | null {
  const t = useTranslate()
  const owner = otherTeamBotOwner(listed)
  if (!owner) {
    return null
  }
  const line = ownerLine(t, owner, group)
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span role="img" aria-label={line} className="flex shrink-0">
          <TeamFace
            target={botHostTarget(listed.hostId)}
            userId={owner.id}
            name={owner.displayName}
            className="size-3.5"
          />
        </span>
      </TooltipTrigger>
      <TooltipContent side="top" className="max-w-72 break-words">
        {line}
      </TooltipContent>
    </Tooltip>
  )
}

/** The hover card's line. */
export function TeamBotHoverOwner({ listed, group }: OwnerProps): React.JSX.Element | null {
  const t = useTranslate()
  const owner = otherTeamBotOwner(listed)
  if (!owner) {
    return null
  }
  const stopped = stoppedLine(t, owner, group)
  return (
    <div className="mt-2.5 flex min-w-0 flex-col gap-1 border-t border-border pt-2 text-xs leading-4 text-foreground">
      <div className="flex min-w-0 items-center gap-1.5">
        <TeamFace
          target={botHostTarget(listed.hostId)}
          userId={owner.id}
          name={owner.displayName}
          className="size-3.5"
        />
        <span className="min-w-0 truncate">{ownerLine(t, owner, group)}</span>
      </div>
      {stopped ? <p className="break-words text-muted-foreground">{stopped}</p> : null}
    </div>
  )
}

/** Under the bot's name on its settings page. */
export function TeamBotSettingsOwner({ listed }: { listed: Listed }): React.JSX.Element | null {
  const t = useTranslate()
  const owner = otherTeamBotOwner(listed)
  if (!owner) {
    return null
  }
  const stopped = stoppedLine(t, owner)
  return (
    <div className="text-xs leading-4 break-words text-muted-foreground">
      <p>{ownerLine(t, owner)}</p>
      {stopped ? <p>{stopped}</p> : null}
    </div>
  )
}
