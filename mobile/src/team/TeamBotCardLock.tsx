// Orca Team: a chat card that sets up what every bot on the server shares is one line for a member.
import type { ReactNode } from 'react'
import { Lock } from 'lucide-react-native'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { useMobileBotCardHost } from '../session/native-chat/transcript/bot-cards/mobile-bot-card-host'
import {
  MobileNativeChatNotificationRow,
  NOTIFICATION_MARK
} from '../session/native-chat/transcript/kit/MobileNativeChatNotificationRow'
import { useMobileColors } from '../theme/use-mobile-color-scheme'
import { useTeamBotAdminsOnly } from './use-team-bots'

/** Why this person can't use a chat's setup cards, or null while they can. */
export function useTeamBotCardLock(): string | null {
  const host = useMobileBotCardHost()
  return useTeamBotAdminsOnly(host?.hostKey, host?.client ?? null)
}

export function TeamBotCardLock({
  kind,
  fontScale,
  children
}: {
  kind: 'google' | 'composio'
  fontScale: number
  children: ReactNode
}) {
  const t = useMobileTranslation()
  const colors = useMobileColors()
  const note = useTeamBotCardLock()
  if (!note) {
    return children
  }
  return (
    <MobileNativeChatNotificationRow
      leading={<Lock size={NOTIFICATION_MARK} strokeWidth={2} color={colors.textMuted} />}
      title={
        kind === 'google'
          ? t('chat.botCards.google.fallbackTitle', 'Google setup')
          : t('chat.botCards.composio.fallbackTitle', 'Composio setup')
      }
      preview={note}
      wraps
      fontScale={fontScale}
    />
  )
}
