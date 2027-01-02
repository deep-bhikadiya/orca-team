// Orca Team: whose bot it is. The owner and admins see everyone's; your own say nothing.
import type { ReactNode } from 'react'
import { otherTeamBotOwner, type TeamBotOwner } from '../../../src/shared/team/team-bots'
import { useListedHostBots } from '../bots/core/host-bot-store'
import type { SettingsFeature } from '../bots/settings/MobileBotSettingsRoot'
import { ListRow } from '../components/list/ListGroup'
import type { Translate } from '../i18n/mobile-i18n'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import type { HomeBotRow } from '../home/bots/home-bot-rows'
import {
  teamBotMark,
  teamBotOwnerLine,
  teamBotStoppedLine,
  type TeamBotMark
} from './team-bot-owner'
import { TeamFace } from './TeamFace'
import { useTeamMe, useTeamPictures } from './use-team'
import { useTeamServerOfRow } from './use-team-bots'

function OwnerFace({ owner, hostKey, size }: Omit<TeamBotMark, 'group'> & { size: number }) {
  const server = useTeamServerOfRow(hostKey)
  const { data: me } = useTeamMe(server)
  // Every row asks for the same people, so the whole list is one question to the server.
  const owners = (useListedHostBots(hostKey) ?? []).map((bot) => otherTeamBotOwner(bot)?.id)
  const picture = useTeamPictures({ server, me }, [...owners, owner.id]).get(owner.id)
  return <TeamFace userId={owner.id} name={owner.displayName} picture={picture} size={size} />
}

/** For a bot's row: the person's face after the bot's name, and the words for who can't see it. */
export function teamBotRowMark(
  t: Translate,
  mark: TeamBotMark | undefined
): { titleMark: ReactNode; accessibilityContext: string } | null {
  return mark
    ? {
        titleMark: <OwnerFace owner={mark.owner} hostKey={mark.hostKey} size={16} />,
        accessibilityContext: [
          teamBotOwnerLine(t, mark.owner, mark.group),
          teamBotStoppedLine(t, mark.owner, mark.group)
        ]
          .filter(Boolean)
          .join(', ')
      }
    : null
}

/** The same for a bot or a group of bots on Home. */
export function homeBotTeamMark(t: Translate, row: HomeBotRow): ReturnType<typeof teamBotRowMark> {
  return row.kind === 'shared'
    ? null
    : teamBotRowMark(
        t,
        row.kind === 'group'
          ? teamBotMark(row.group, row.computerKey, true).team
          : teamBotMark(row.bot, row.computerKey).team
      )
}

function OwnerRow({ owner, hostKey }: { owner: TeamBotOwner; hostKey: string }) {
  const t = useMobileTranslation()
  const title = teamBotOwnerLine(t, owner)
  const stopped = teamBotStoppedLine(t, owner)
  return (
    <ListRow
      leading={<OwnerFace owner={owner} hostKey={hostKey} size={24} />}
      title={title}
      wrapTitle
      subtitle={stopped ?? undefined}
      subtitleLines={0}
      accessible
      accessibilityLabel={[title, stopped].filter(Boolean).join(', ')}
    />
  )
}

/** The line under a bot's name in its settings. */
export function teamBotOwnerSetting(bot: object, hostKey: string): SettingsFeature {
  const owner = otherTeamBotOwner(bot)
  return {
    rows: owner
      ? [
          {
            key: 'team-owner',
            group: 'identity',
            node: <OwnerRow owner={owner} hostKey={hostKey} />
          }
        ]
      : [],
    page: null
  }
}
