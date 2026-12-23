import React from 'react'
import { UserPlus } from 'lucide-react'
import { ContextMenuItem } from '@/components/ui/context-menu'
import { useTranslate } from '@/i18n/use-translate'
import { requestShareDialog } from './share-dialog-request'
import { useTeamTabSessions } from './team-terminals'

/** Only for people who may share, and only for terminals on a team server: chats are open to the project. */
export function TeamShareMenuItem({ tabId }: { tabId: string }): React.JSX.Element | null {
  const t = useTranslate()
  const sessions = useTeamTabSessions(tabId)
  if (!sessions.some((session) => session.canShare)) {
    return null
  }
  return (
    <ContextMenuItem onSelect={() => requestShareDialog(tabId)}>
      <UserPlus className="size-3.5 shrink-0" />
      {t('team.session.share', 'Share with a Teammate…')}
    </ContextMenuItem>
  )
}
