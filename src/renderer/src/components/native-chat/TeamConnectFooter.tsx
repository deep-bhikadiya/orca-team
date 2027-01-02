// Orca Team: a Connect card's action bar. Only an admin connects a service, so a member can just put the card away.
import type { ReactNode } from 'react'
import { TeamAdminsOnlyNote } from '@/components/settings/team/TeamAdminOnly'
import { botTarget, type BotOnHost } from '@/lib/bot-hosts'
import { useTeamAdminsOnlyNote } from '@/runtime/team/team-admins-only'
import { NativeChatOfferActions, type NativeChatOffer } from './NativeChatOfferActions'

/** The card's own `footer`, except for a member of the bot's team server. */
export function useTeamConnectFooter(
  bot: BotOnHost,
  offer: NativeChatOffer,
  connected: boolean,
  footer: ReactNode
): ReactNode {
  const note = useTeamAdminsOnlyNote({ target: botTarget(bot), onServer: true })
  if (!note) {
    return footer
  }
  return connected ? undefined : (
    <NativeChatOfferActions offer={offer} start={<TeamAdminsOnlyNote>{note}</TeamAdminsOnlyNote>} />
  )
}
