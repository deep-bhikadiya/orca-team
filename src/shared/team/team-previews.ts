// Orca Team: previews of running apps as the server sends them and the app shows them.

/** `project`: people who have the project, signed in. `everyone`: whoever has the link. */
export const TEAM_PREVIEW_AUDIENCES = ['project', 'everyone'] as const
export type TeamPreviewAudience = (typeof TEAM_PREVIEW_AUDIENCES)[number]

/** The name of a link: what people read in it, if anything, then the project's code and the app's port. Only those
 *  two say which preview it is. */
export const TEAM_PREVIEW_NAME = /^(?:[a-z0-9-]+-)?([a-z2-7]{10}-\d{1,5})$/

export type TeamPreview = {
  id: string
  port: number
  audience: TeamPreviewAudience
  url: string
  /** Null for one the person asking started. */
  startedBy: string | null
  /** The same person, for their picture. Older servers don't say. */
  startedById?: string
  canChange: boolean
  /** Whether its own app answers, not another one on the same port. Servers before v0.1.16 don't say. */
  isRunning?: boolean
}

/** A project's previews, and the running apps the person asking may start one of. */
export type TeamPreviews = {
  /** `this-computer`: links open only on the computer the server runs on. `missing`: previews are off. */
  address: 'web' | 'this-computer' | 'missing'
  apps: { port: number; startedBy: 'you' | 'project'; hasPreview?: boolean }[]
  previews: TeamPreview[]
}
