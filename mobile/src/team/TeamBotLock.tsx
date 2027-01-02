// Orca Team: what a member can't change about their own bot, because every bot on the server shares it, or
// because it runs as the server's own user. The server refuses it too.
import { createContext, useContext, type ReactNode } from 'react'
import { ListRow } from '../components/list/ListGroup'
import { SheetHeader } from '../components/nav-bar/SheetHeader'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { useBackClaim } from '../navigation/use-back-claim'
import { SettingsNote } from '../settings/settings-screen-frame'

/** The note of `useTeamBotAdminsOnly`, for the pages inside a bot's settings. */
export const TeamBotLockContext = createContext<string | null>(null)

export const useTeamBotLock = (): string | null => useContext(TeamBotLockContext)

/** Why this person can't add a tool that runs a command, or null while they can. */
export function useTeamCommandToolLock(): string | null {
  const t = useMobileTranslation()
  return useTeamBotLock()
    ? t(
        'team.bots.commandToolsAdminsOnly',
        'Only team admins can add a tool that runs a command. You can add one that has a web address.'
      )
    : null
}

/** A setting's row that opens nothing and says why. */
export function TeamLockedRow({ title, note }: { title: string; note: string }) {
  return (
    <ListRow
      title={title}
      subtitle={note}
      disabled
      accessible
      accessibilityLabel={`${title}, ${note}`}
    />
  )
}

/** In place of a setting's page, which a chat can open too. */
export function TeamLockedPage(props: {
  title: string
  note: string
  banner: ReactNode
  onBack: { label: string; onPress: () => void }
}) {
  useBackClaim(() => {
    props.onBack.onPress()
    return true
  })
  return (
    <>
      <SheetHeader title={props.title} onBack={props.onBack} />
      {props.banner}
      <SettingsNote>{props.note}</SettingsNote>
    </>
  )
}
