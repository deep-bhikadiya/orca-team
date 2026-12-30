import React from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { TeamFace } from '../team-people/TeamFace'
import { useTeamRowChat, useTeamTabSessions, type TeamSession } from './team-terminals'

type OwnerNameProps = { tabId: string; paneKey: string; worktreeId: string; className?: string }

/** The person behind a side bar row that someone else started; nothing on your own, or without a team server. */
export function TeamSessionOwnerName({
  tabId,
  paneKey,
  worktreeId,
  className
}: OwnerNameProps): React.JSX.Element | null {
  const terminals = useTeamTabSessions(tabId)
  const chat = useTeamRowChat(paneKey, worktreeId)
  return <TeamStartedBy sessions={chat ? [chat] : terminals} className={className} />
}

export function TeamStartedBy({
  sessions,
  className
}: {
  sessions: readonly TeamSession[]
  className?: string
}): React.JSX.Element | null {
  const t = useTranslate()
  const session = sessions.find(({ owner, access }) => owner && access !== 'own')
  if (!session?.owner) {
    return null
  }
  const { environmentId, owner } = session
  const name = owner.displayName
  const label = t('team.session.startedBy', 'Started by {{name}}', { name })
  return (
    <span
      data-team-session-owner=""
      className={cn(
        'inline-flex max-w-28 shrink-0 items-center gap-1 overflow-hidden text-muted-foreground',
        className
      )}
      title={label}
    >
      <span className="sr-only">{label}</span>
      <TeamFace
        target={{ kind: 'environment', environmentId }}
        userId={owner.id}
        name={name}
        className="size-3.5"
      />
      <span aria-hidden className="min-w-0 truncate">
        {name}
      </span>
    </span>
  )
}
