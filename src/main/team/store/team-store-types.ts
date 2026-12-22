// Orca Team: the team store's records as callers see them. Electron-free, so the worker, its client and
// tests share one shape.

export {
  TEAM_PROJECT_ACCESS_LEVELS,
  TEAM_ROLES,
  TEAM_USER_STATUSES,
  type TeamInvite,
  type TeamProjectAccess,
  type TeamProjectAccessLevel,
  type TeamRole,
  type TeamUser,
  type TeamUserStatus
} from '../../../shared/team/team-records'

export const TEAM_SESSION_ACCESS_LEVELS = ['view', 'control'] as const
export type TeamSessionAccessLevel = (typeof TEAM_SESSION_ACCESS_LEVELS)[number]

export const TEAM_CLIENT_KINDS = ['web', 'desktop', 'cli', 'pairing'] as const
export type TeamClientKind = (typeof TEAM_CLIENT_KINDS)[number]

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
