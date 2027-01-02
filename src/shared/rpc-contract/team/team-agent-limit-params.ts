// Orca Team: parameters of the RPC methods that limit what members may use with an agent.
import { z } from 'zod'
import { lazyZodSchema } from '../../schema/lazy-zod-schema'
import { isTuiAgent } from '../../agent-launch/catalog/tui-agent-config'
import { ULTRACODE } from '../../team/agent-limits'

const Named = lazyZodSchema(() =>
  z.object({ id: z.string().trim().min(1).max(256), label: z.string().max(256) })
)

/** At least one model and level, or nobody could start a chat. Ultracode alone names no level to run at. */
export const TeamAgentLimitSchema = lazyZodSchema(() =>
  z.object({
    models: z.array(Named).min(1).max(5_000).optional(),
    efforts: z
      .array(z.string().trim().min(1).max(64))
      .max(32)
      .refine((levels) => levels.some((level) => level !== ULTRACODE))
      .optional(),
    speeds: z.array(Named).max(32).optional()
  })
)

export const TeamAgentLimitParams = lazyZodSchema(() =>
  z.object({
    agent: z.string().max(64).refine(isTuiAgent),
    limit: TeamAgentLimitSchema.nullable(),
    /** What it replaces. Refused when that isn't what is saved, as somebody else changed it. */
    was: TeamAgentLimitSchema.nullable().optional()
  })
)
