import React from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { ipcOrRuntimeTargetForHostId } from '@/runtime/rpc/targets/runtime-client-target'
import { chatPaneKey } from '#shared/agent-session/view/chat-pane-address'
import type { Tab } from '#shared/workspace-layout/tab-groups/tab-types'
import type { Worktree } from '#shared/worktree/types'
import { TeamFace } from '../team-people/TeamFace'
import { useTeamWorkspaceMaker } from '../team-people/team-workspace-makers'
import { useTeamRowChat, useTeamTabSessions, useTeamWorkspaceSessions } from './team-terminals'
import { teamWorkspacePeople } from './team-workspace-people'

const MAX_FACES = 3

/** What it needs of the side bar's card. A card can stand for one tab. */
type Card = {
  worktree: Pick<Worktree, 'id' | 'hostId' | 'instanceId'>
  tab?: { tab: Pick<Tab, 'entityId' | 'contentType'> }
}

/** Whose workspace a side bar card shows: whoever made it, then everyone with a session open in it. */
export function TeamWorkspacePeople({ card }: { card: Card }): React.JSX.Element | null {
  const { worktree } = card
  const tab = card.tab?.tab
  const target = ipcOrRuntimeTargetForHostId(worktree.hostId)
  // One tab's card is about that tab.
  const maker = useTeamWorkspaceMaker(target, tab ? null : worktree)
  const all = useTeamWorkspaceSessions(worktree.id)
  const ofTab = useTeamTabSessions(tab?.entityId ?? '')
  const chat = useTeamRowChat(
    tab?.contentType === 'agent-session' ? chatPaneKey(tab.entityId) : '',
    worktree.id
  )
  const t = useTranslate()
  const people = teamWorkspacePeople(maker, tab ? (chat ? [chat] : ofTab) : all)
  if (people.length === 0) {
    return null
  }
  const others = people
    .filter(({ id }) => id !== maker?.id)
    .map(({ displayName, isYou }) => (isYou ? t('settings.team.you', 'You') : displayName))
    .join(', ')
  const label = maker
    ? [
        maker.isYou
          ? t('team.workspace.madeByYou', 'Made by you')
          : t('team.workspace.madeBy', 'Made by {{name}}', { name: maker.displayName }),
        others && t('team.workspace.alsoHere', 'Also here: {{people}}', { people: others })
      ]
        .filter(Boolean)
        .join(' · ')
    : t('team.workspace.sessionsOf', 'Terminals and chats of: {{people}}', { people: others })
  // Whoever only has something open here must not look like the one who made it.
  const named = tab ? people[0] : maker
  const hidden = people.length - MAX_FACES
  return (
    <span
      data-team-workspace-people=""
      title={label}
      className="ml-auto inline-flex min-w-0 shrink-0 items-center gap-1 text-3xs leading-none text-muted-foreground"
    >
      <span className="sr-only">{label}</span>
      <span aria-hidden className="inline-flex shrink-0 -space-x-1">
        {people.slice(0, MAX_FACES).map((person) => (
          <TeamFace
            key={person.id}
            target={target}
            userId={person.id}
            name={person.displayName}
            className="ring-1 ring-worktree-sidebar"
          />
        ))}
      </span>
      {hidden > 0 ? (
        <span aria-hidden className="shrink-0">
          +{hidden}
        </span>
      ) : null}
      {/* Your own picture is enough for you. */}
      {named && !named.isYou ? (
        <span aria-hidden className="max-w-20 min-w-0 truncate @max-[200px]/card-body:hidden">
          {named.displayName}
        </span>
      ) : null}
    </span>
  )
}
