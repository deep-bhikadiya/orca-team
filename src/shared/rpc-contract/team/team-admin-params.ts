// Orca Team: parameters of the team administration RPC methods.
import { z } from 'zod'
import { lazyZodSchema } from '../../schema/lazy-zod-schema'

export const TEAM_INVITE_MAX_HOURS = 24 * 30

export const TeamUserIdParams = lazyZodSchema(() => z.object({ userId: z.string().min(1).max(64) }))
// The same limits as the sign-in API, so no password is set that it would then refuse.
export const TeamOwnerPasswordParams = lazyZodSchema(() =>
  z.object({ password: z.string().max(1024).regex(/\S/, 'The password cannot be blank.') })
)
export const TeamInviteCreateParams = lazyZodSchema(() =>
  z.object({
    role: z.enum(['admin', 'member']),
    email: z.string().email().max(320).nullable().optional(),
    expiresInHours: z.number().int().min(1).max(TEAM_INVITE_MAX_HOURS).default(72)
  })
)
export const TeamInviteListParams = lazyZodSchema(() =>
  z.object({ includeClosed: z.boolean().default(false) })
)
export const TeamInviteRevokeParams = lazyZodSchema(() =>
  z.object({ inviteId: z.string().min(1).max(64) })
)
export const TeamSetRoleParams = lazyZodSchema(() =>
  z.object({ userId: z.string().min(1).max(64), role: z.enum(['admin', 'member']) })
)
export const TeamSetStatusParams = lazyZodSchema(() =>
  z.object({
    userId: z.string().min(1).max(64),
    status: z.enum(['active', 'suspended', 'removed'])
  })
)
export const TeamSetSettingParams = lazyZodSchema(() =>
  z.object({ key: z.string().min(1).max(100), value: z.unknown() })
)

export const TeamDeviceIdParams = lazyZodSchema(() =>
  z.object({ deviceId: z.string().min(1).max(256) })
)
export const TeamSessionIdParams = lazyZodSchema(() =>
  z.object({ sessionId: z.string().min(1).max(64) })
)

export const TeamProjectGrantParams = lazyZodSchema(() =>
  z.object({
    userId: z.string().min(1).max(64),
    projectId: z.string().min(1).max(256),
    level: z.enum(['view', 'use', 'manage']).default('use')
  })
)
export const TeamProjectRevokeParams = lazyZodSchema(() =>
  z.object({ userId: z.string().min(1).max(64), projectId: z.string().min(1).max(256) })
)
export const TeamProjectListParams = lazyZodSchema(() =>
  z.object({ userId: z.string().min(1).max(64).optional() })
)

export const TeamProjectGithubListParams = lazyZodSchema(() =>
  z.object({ projectId: z.string().min(1).max(256) })
)
export const TeamProjectGithubAddParams = lazyZodSchema(() =>
  z.object({ projectId: z.string().min(1).max(256), fullName: z.string().min(3).max(201) })
)
export const TeamProjectGithubRemoveParams = lazyZodSchema(() =>
  z.object({ projectId: z.string().min(1).max(256), repoId: z.number().int().positive() })
)

export const TeamSessionGrantParams = lazyZodSchema(() =>
  z.object({
    userId: z.string().min(1).max(64),
    terminal: z.string().min(1).max(256),
    level: z.enum(['view', 'control']).default('view')
  })
)
export const TeamSessionRevokeAccessParams = lazyZodSchema(() =>
  z.object({ userId: z.string().min(1).max(64), terminal: z.string().min(1).max(256) })
)

export const TeamTerminalsDescribeParams = lazyZodSchema(() =>
  z.object({ terminals: z.array(z.string().min(1).max(256)).max(500) })
)

export const TeamGithubConnectParams = lazyZodSchema(() =>
  z.object({ token: z.string().min(20).max(400) })
)
