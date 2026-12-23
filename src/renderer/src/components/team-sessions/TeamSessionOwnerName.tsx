import React from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { useTeamTabSessions, type TeamSession } from './team-terminals'

type OwnerNameProps = { tabId: string; className?: string }

/** The person behind a tab someone else started; nothing on your own, or without a team server. */
export function TeamSessionOwnerName({
  tabId,
  className
}: OwnerNameProps): React.JSX.Element | null {
  return <TeamStartedBy sessions={useTeamTabSessions(tabId)} className={className} />
}

export function TeamStartedBy({
  sessions,
  className
}: {
  sessions: readonly TeamSession[]
  className?: string
}): React.JSX.Element | null {
  const t = useTranslate()
  const name = sessions.find((session) => session.owner && session.access !== 'own')?.owner
    ?.displayName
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
