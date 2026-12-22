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

export type TeamProjectAccess = {
  userId: string
  projectId: string
  level: TeamProjectAccessLevel
  grantedBy: string | null
  grantedAt: number
}
