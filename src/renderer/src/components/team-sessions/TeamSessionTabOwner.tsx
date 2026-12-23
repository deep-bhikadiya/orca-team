import React from 'react'
import { lazyWithRetry } from '@/app-shell/startup/lazy-with-retry'
import { getRepoIdFromWorktreeId } from '../../../../shared/worktree/id'
import { TeamStartedBy } from './TeamSessionOwnerName'
import { requestShareDialog, useShareDialogRequested } from './share-dialog-request'
import { useTeamTabChat, useTeamTabSessions } from './team-terminals'

const LazyTeamShareDialog = lazyWithRetry(
  () => import('./TeamShareDialog').then((m) => ({ default: m.TeamShareDialog })),
  { reloadKey: 'team-share-dialog' }
)

/** Beside an owner's name the title asks for its full width, so in a full tab bar the name gives way first. */
export const TEAM_TAB_LABEL_CLASSES = '[&:has(+[data-team-session-owner])]:basis-auto'

export function TeamSessionTabOwner({
  tabId,
  worktreeId,
  title
}: {
  tabId: string
  worktreeId: string
  title: string
}): React.JSX.Element {
  const terminals = useTeamTabSessions(tabId)
  const chat = useTeamTabChat(tabId, worktreeId)
  const sessions = chat ? [chat] : terminals
  const sharing = useShareDialogRequested(tabId)
  return (
    <>
      <TeamStartedBy sessions={sessions} className="mr-1 min-w-0 shrink-[99]" />
      {sharing && sessions.length > 0 ? (
        // The tab around it takes clicks and keys that React passes on from the dialog.
        <span
          className="contents"
          onClick={(event) => event.stopPropagation()}
          onDoubleClick={(event) => event.stopPropagation()}
          onPointerDown={(event) => event.stopPropagation()}
          onKeyDown={(event) => event.stopPropagation()}
          onContextMenu={(event) => event.stopPropagation()}
        >
          <React.Suspense fallback={null}>
            <LazyTeamShareDialog
              sessions={sessions}
              isChat={chat !== undefined}
              projectId={
                worktreeId.startsWith('folder:')
                  ? worktreeId
                  : getRepoIdFromWorktreeId(worktreeId) || null
              }
              title={title}
              onClose={() => requestShareDialog(null)}
            />
          </React.Suspense>
        </span>
      ) : null}
    </>
  )
}
