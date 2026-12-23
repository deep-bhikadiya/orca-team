import React from 'react'
import { lazyWithRetry } from '@/app-shell/startup/lazy-with-retry'
import { requestProjectPeople, useProjectPeopleRequest } from './project-people-request'

const LazyTeamProjectPeopleDialog = lazyWithRetry(
  () => import('./TeamProjectPeopleDialog').then((m) => ({ default: m.TeamProjectPeopleDialog })),
  { reloadKey: 'team-project-people-dialog' }
)
const LazyTeamProjectGithubDialog = lazyWithRetry(
  () => import('./TeamProjectGithubDialog').then((m) => ({ default: m.TeamProjectGithubDialog })),
  { reloadKey: 'team-project-github-dialog' }
)

/** The dialog that a project's menu asked for. */
export function TeamProjectPeople({ repoId }: { repoId: string }): React.JSX.Element | null {
  const request = useProjectPeopleRequest(repoId)
  return request ? (
    // The project header around it takes clicks and keys that React passes on from the dialog.
    <span
      className="contents"
      onClick={(event) => event.stopPropagation()}
      onDoubleClick={(event) => event.stopPropagation()}
      onPointerDown={(event) => event.stopPropagation()}
      onKeyDown={(event) => event.stopPropagation()}
      onContextMenu={(event) => event.stopPropagation()}
    >
      <React.Suspense fallback={null}>
        {request.dialog === 'people' ? (
          <LazyTeamProjectPeopleDialog
            target={request.host.target}
            selfId={request.host.me.user.id}
            projectId={request.projectId}
            name={request.name}
            onClose={() => requestProjectPeople(repoId, null)}
          />
        ) : (
          <LazyTeamProjectGithubDialog
            target={request.host.target}
            projectId={request.projectId}
            name={request.name}
            onClose={() => requestProjectPeople(repoId, null)}
          />
        )}
      </React.Suspense>
    </span>
  ) : null
}
