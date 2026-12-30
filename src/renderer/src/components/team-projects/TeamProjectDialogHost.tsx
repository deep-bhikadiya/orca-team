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

/** The dialog that a project's or a workspace's menu asked for. */
export function TeamProjectDialogHost(): React.JSX.Element | null {
  const request = useProjectPeopleRequest()
  return request ? (
    <React.Suspense fallback={null}>
      {request.dialog === 'people' ? (
        <LazyTeamProjectPeopleDialog
          target={request.host.target}
          selfId={request.host.me.user.id}
          projectId={request.projectId}
          name={request.name}
          onClose={() => requestProjectPeople(null)}
        />
      ) : (
        <LazyTeamProjectGithubDialog
          target={request.host.target}
          projectId={request.projectId}
          name={request.name}
          onClose={() => requestProjectPeople(null)}
        />
      )}
    </React.Suspense>
  ) : null
}
