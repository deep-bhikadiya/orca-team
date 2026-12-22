// Orca Team: the team store's records as callers see them. Electron-free, so the worker, its client and
// tests share one shape.

export const TEAM_ROLES = ['owner', 'admin', 'member'] as const
export type TeamRole = (typeof TEAM_ROLES)[number]

export const TEAM_USER_STATUSES = ['active', 'suspended', 'removed'] as const
export type TeamUserStatus = (typeof TEAM_USER_STATUSES)[number]

export const TEAM_PROJECT_ACCESS_LEVELS = ['view', 'use', 'manage'] as const
export type TeamProjectAccessLevel = (typeof TEAM_PROJECT_ACCESS_LEVELS)[number]

export const TEAM_SESSION_ACCESS_LEVELS = ['view', 'control'] as const
export type TeamSessionAccessLevel = (typeof TEAM_SESSION_ACCESS_LEVELS)[number]

export const TEAM_CLIENT_KINDS = ['web', 'desktop', 'cli', 'pairing'] as const
export type TeamClientKind = (typeof TEAM_CLIENT_KINDS)[number]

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

export type TeamAuthSession = {
  id: string
  userId: string
  deviceId: string | null
  clientKind: TeamClientKind
  label: string | null
  createdAt: number
  lastSeenAt: number
  expiresAt: number
  revokedAt: number | null
  revokedBy: string | null
  revokeReason: string | null
}

export type TeamDeviceLink = {
  deviceId: string
  userId: string
  label: string | null
  linkedAt: number
  linkedBy: string | null
  revokedAt: number | null
}

export type TeamProjectAccess = {
  userId: string
  projectId: string
  level: TeamProjectAccessLevel
  grantedBy: string | null
  grantedAt: number
}

export type TeamSessionAccess = {
  userId: string
  agentSessionId: string
  level: TeamSessionAccessLevel
  grantedBy: string | null
  grantedAt: number
}

export type TeamSetting = {
  key: string
  value: unknown
  updatedAt: number
  updatedBy: string | null
}

export type TeamAuditEntry = {
  id: number
  at: number
  actorUserId: string | null
  actorDeviceId: string | null
  action: string
  targetType: string | null
  targetId: string | null
  detail: unknown
}
