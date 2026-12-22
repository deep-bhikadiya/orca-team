// Orca Team: parameters of the activity log RPC method.
import { z } from 'zod'
import { lazyZodSchema } from '../../schema/lazy-zod-schema'

export const TeamAuditListParams = lazyZodSchema(() =>
  z.object({
    /** The last entry already read; the page continues below it. */
    beforeId: z.number().int().positive().optional(),
    /** Only what this person did or had done to them. */
    userId: z.string().min(1).max(64).optional()
  })
)
