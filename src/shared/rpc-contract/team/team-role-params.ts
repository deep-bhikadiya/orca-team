// Orca Team: parameters of the role permission RPC methods.
import { z } from 'zod'
import { lazyZodSchema } from '../../schema/lazy-zod-schema'
import { TEAM_ADMIN_CHOICES } from '../../team/team-role-permissions'

export const TeamRolePermissionParams = lazyZodSchema(() =>
  z.object({
    role: z.enum(['admin', 'member']),
    permission: z.enum(TEAM_ADMIN_CHOICES),
    allowed: z.boolean()
  })
)
