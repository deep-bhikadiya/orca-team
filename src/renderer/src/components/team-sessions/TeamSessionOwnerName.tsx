import React from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { useTeamTabSessions } from './team-terminals'

/** The person behind a tab someone else started; nothing on your own, or without a team server. */
export function TeamSessionOwnerName({
  tabId,
  className
}: {
  tabId: string
  className?: string
}): React.JSX.Element | null {
  const t = useTranslate()
  const name = useTeamTabSessions(tabId).find(
    (session) => session.owner && session.access !== 'own'
  )?.owner?.displayName
  if (!name) {
    return null
  }
  const label = t('team.session.startedBy', 'Started by {{name}}', { name })
  return (
    <span
      data-team-session-owner=""
      className={cn('max-w-24 shrink-0 truncate text-muted-foreground', className)}
      title={label}
    >
      <span className="sr-only">{label}</span>
      <span aria-hidden>{name}</span>
    </span>
  )
}
