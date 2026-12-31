// Orca Team: people's profile pictures, as the server takes them and clients show them.

/** Pixels each way. Large enough for the biggest place a picture is shown in, on a sharp screen. */
export const TEAM_PICTURE_SIZE = 256
export const MAX_TEAM_PICTURE_BYTES = 64 * 1024
/** One answer with this many of the largest pictures still fits in a message to a client. */
export const MAX_TEAM_PICTURES_PER_CALL = 30

export type TeamPicture = {
  /** The person. */
  id: string
  /** Null without a picture, and for someone this person shares no project with. */
  version: string | null
  /** Base64. Left out when the client said that it has this version. */
  jpeg?: string
}

export const MAX_TEAM_WORKSPACES_PER_CALL = 200

export type TeamWorkspacePerson = { id: string; displayName: string; isYou: boolean }

/** Who made a workspace; null when nobody was recorded. */
export type TeamWorkspaceMaker = {
  workspace: string
  madeBy: TeamWorkspacePerson | null
  /** Everyone with a terminal or chat open in it. Servers up to v0.1.17 leave it out. */
  sessionsOf?: TeamWorkspacePerson[]
}

/** Which of so many colors a person's initials have: the same one everywhere. */
export function teamFaceColorIndex(userId: string, colors: number): number {
  let sum = 0
  for (const letter of userId) {
    sum = (sum * 31 + (letter.codePointAt(0) ?? 0)) % 1_000_003
  }
  return sum % colors
}
