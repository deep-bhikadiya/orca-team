// Orca Team: people, invites and project grants as the server sends them and Settings shows them.

export const TEAM_ROLES = ['owner', 'admin', 'member'] as const
export type TeamRole = (typeof TEAM_ROLES)[number]

export const TEAM_USER_STATUSES = ['active', 'suspended', 'removed'] as const
export type TeamUserStatus = (typeof TEAM_USER_STATUSES)[number]

export const TEAM_PROJECT_ACCESS_LEVELS = ['view', 'use', 'manage'] as const
export type TeamProjectAccessLevel = (typeof TEAM_PROJECT_ACCESS_LEVELS)[number]

export type TeamUser = {
  id: string
  email: string
  displayName: string
  gitName: string | null
  gitEmail: string | null
  role: TeamRole
  status: TeamUserStatus
  hasPassword: boolean
  createdAt: number
  updatedAt: number
  lastSignInAt: number | null
}

export type TeamInvite = {
  id: string
  email: string | null
  role: Exclude<TeamRole, 'owner'>
  createdBy: string
  createdAt: number
  expiresAt: number
  redeemedBy: string | null
  redeemedAt: number | null
  revokedAt: number | null
}

/** One signed-in browser or app, with the sign-in that made it. */
export type TeamDevice = {
  deviceId: string
  name: string
  /** Null for a device paired the old way (`orca pair`), which acts as the owner. */
  userId: string | null
  person: string | null
  signedInAt: number
  lastSeenAt: number | null
  /** The one this call came through. */
  current: boolean
  canEnd: boolean
}

export type TeamActivityEntry = {
  id: number
  at: number
  action: string
  actor: { id: string | null; name: string } | null
  /** The person it was done to, or the email an invite was for. */
  target: { id: string | null; name: string } | null
  detail: Record<string, unknown>
}

export type TeamActivityPage = {
  entries: TeamActivityEntry[]
  /** Older entries are left. */
  more: boolean
  people: { id: string; name: string }[]
}

export type TeamProjectAccess = {
  userId: string
  projectId: string
  level: TeamProjectAccessLevel
  grantedBy: string | null
  grantedAt: number
}

export const TEAM_SESSION_ACCESS_LEVELS = ['view', 'control'] as const
export type TeamSessionAccessLevel = (typeof TEAM_SESSION_ACCESS_LEVELS)[number]

/** `agentSessionId` is the terminal's handle. */
export type TeamSessionAccess = {
  userId: string
  agentSessionId: string
  level: TeamSessionAccessLevel
  grantedBy: string | null
  grantedAt: number
}

/** Refuses a session nobody shared with the person; the pane says so in its own words instead. */
export const TEAM_OTHERS_SESSION = "This is another person's session. Ask a team admin for access."

/** A chat acts with the accounts and access of the person who started it. */
export const TEAM_OTHERS_CHAT =
  "This is another person's chat. You can read it, but not write in it. Start your own to ask something."

/** Whose terminal it is, and what the person asking may do with it. */
export type TeamTerminal = {
  terminal: string
  /** Null when nobody was recorded. */
  owner: { id: string; displayName: string } | null
  /** `manage`: an admin, who can use every session. */
  access: 'own' | 'manage' | TeamSessionAccessLevel | 'none'
}

/** The name of the variable the server's settings file sets for each provider; never its value. */
export type TeamProviderKeys = { claude: string | null; codex: string | null }

/** The GitHub repositories of a project, as the person asking may see and change them. */
export type TeamProjectGithub = {
  linked: {
    repoId: number
    fullName: string
    canPush: boolean
    /** Null for someone who is gone. */
    addedBy: string | null
  }[]
  /** What the project's remotes and submodules name and nobody linked yet. `remote` is null for a submodule. */
  found: { remote: string | null; fullName: string; canLink: boolean }[]
  canUnlink: boolean
}
