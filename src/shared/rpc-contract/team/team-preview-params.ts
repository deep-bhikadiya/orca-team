// Orca Team: parameters of the calls about previews of running apps.
import { z } from 'zod'
import { lazyZodSchema } from '../../schema/lazy-zod-schema'
import { TEAM_PREVIEW_AUDIENCES } from '../../team/team-previews'

const projectId = lazyZodSchema(() => z.string().min(1).max(256))
const previewId = lazyZodSchema(() => z.string().min(1).max(64))
const audience = lazyZodSchema(() => z.enum(TEAM_PREVIEW_AUDIENCES))

export const TeamPreviewListParams = lazyZodSchema(() => z.object({ projectId }))
export const TeamPreviewStartParams = lazyZodSchema(() =>
  z.object({ projectId, port: z.number().int().min(1).max(65535), audience })
)
export const TeamPreviewAudienceParams = lazyZodSchema(() =>
  z.object({ projectId, previewId, audience })
)
export const TeamPreviewStopParams = lazyZodSchema(() => z.object({ projectId, previewId }))
export const TeamPreviewOpenParams = lazyZodSchema(() =>
  // Where to start on the preview's own address. Orca checks a `path` as a file and a `page` as a browser tab.
  z.object({ previewId, startAt: z.string().startsWith('/').max(8192).default('/') })
)
