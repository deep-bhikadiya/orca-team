// Orca Team: parameters of the calls about previews of running apps.
import { z } from 'zod'
import { lazyZodSchema } from '../../schema/lazy-zod-schema'
import { TEAM_PREVIEW_AUDIENCES } from '../../team/team-previews'

const projectId = z.string().min(1).max(256)
const previewId = z.string().min(1).max(64)
const audience = z.enum(TEAM_PREVIEW_AUDIENCES)

export const TeamPreviewListParams = lazyZodSchema(() => z.object({ projectId }))
export const TeamPreviewStartParams = lazyZodSchema(() =>
  z.object({ projectId, port: z.number().int().min(1).max(65535), audience })
)
export const TeamPreviewAudienceParams = lazyZodSchema(() =>
  z.object({ projectId, previewId, audience })
)
export const TeamPreviewStopParams = lazyZodSchema(() => z.object({ projectId, previewId }))
export const TeamPreviewOpenParams = lazyZodSchema(() =>
  // The page on the preview's own address to show first.
  z.object({ previewId, path: z.string().startsWith('/').max(8192).default('/') })
)
