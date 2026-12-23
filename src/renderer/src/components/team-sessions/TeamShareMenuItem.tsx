import React from 'react'
import { UserPlus } from 'lucide-react'
import { ContextMenuItem } from '@/components/ui/context-menu'
import { useTranslate } from '@/i18n/use-translate'
import { requestShareDialog } from './share-dialog-request'
import { useTeamTabChat, useTeamTabSessions } from './team-terminals'

/** Only for people who may share, and only on a team server. */
export function TeamShareMenuItem({
  tabId,
  worktreeId
}: {
  tabId: string
  worktreeId: string
}): React.JSX.Element | null {
  const t = useTranslate()
  const sessions = useTeamTabSessions(tabId)
  const chat = useTeamTabChat(tabId, worktreeId)
  if (!chat?.canShare && !sessions.some((session) => session.canShare)) {
    return null
  }
  return (
    <ContextMenuItem onSelect={() => requestShareDialog(tabId)}>
      <UserPlus className="size-3.5 shrink-0" />
      {t('team.session.share', 'Share with a Teammate…')}
    </ContextMenuItem>
  )
}
