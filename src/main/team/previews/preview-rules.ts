// Orca Team: whose apps and previews are whose.
import { TeamAdminError } from '../admin/team-admin-service'
import type { TeamAuditInput } from '../store/team-store-grants'
import type { StoredPreview } from '../store/team-store-previews'
import type { TeamUser } from '../store/team-store-types'
import { isRunBy, type RunningApp } from './preview-apps'

export type PreviewActor = Pick<TeamUser, 'id' | 'role'> & {
  /** An agent in a chat: it has only the apps of the project's chats, whoever it writes for. */
  isChat?: boolean
}

/** Which of the apps on a port the server itself just started. */
export type KeptPlace = { account: number; commandHash: string }

export type StartOptions = {
  /** The app that the server itself just started. */
  kept?: KeptPlace
  /** Aborted once nobody waits for the link any more. */
  gone?: AbortSignal
  /** Leaves who can see it as someone else chose, for a window that may not have shown that yet. */
  opensOnly?: boolean
}

/** Whose own apps they have besides those of the project's chats. */
export const ownerOf = (actor: PreviewActor): string | null => (actor.isChat ? null : actor.id)

/** What a chat started is the project's, like the chat. */
export const mayChange = (actor: PreviewActor, preview: StoredPreview): boolean =>
  preview.app?.ofChats === true ||
  (!actor.isChat && (actor.role !== 'member' || actor.id === preview.createdBy))

/** Whether an app that this person may show is the one that a preview was opened for. */
export const isPreviewOf = (
  { app, createdBy }: StoredPreview,
  running: RunningApp,
  actor: PreviewActor
): boolean =>
  app !== null &&
  isRunBy(app, running) &&
  (running.startedBy === 'project' ? app.ofChats : !app.ofChats && createdBy === actor.id)

/** For the activity log. */
export const auditOf = (
  actor: PreviewActor,
  action: string,
  { projectId, port, audience }: StoredPreview
): TeamAuditInput => ({
  actorUserId: actor.id,
  action,
  targetType: 'user',
  targetId: actor.id,
  detail: { projectId, port, audience }
})

export function appOnPort(
  running: readonly RunningApp[],
  port: number,
  actor: PreviewActor,
  kept?: KeptPlace
): RunningApp {
  const there = running.filter(
    (one) => one.port === port && (!kept || one.account === kept.account)
  )
  const app = there.find((one) => one.commandHash === kept?.commandHash) ?? there.at(-1)
  if (!app) {
    throw new TeamAdminError(
      'not_found',
      actor.isChat
        ? `No app that this project's chats started is running on port ${port}. One that runs in someone's terminal is shown from there, or with Preview App in the project's menu.`
        : `No app of yours or of this project's chats is running on port ${port}.`
    )
  }
  return app
}
