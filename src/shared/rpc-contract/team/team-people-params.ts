// Orca Team: parameters of the calls about people's pictures and whose workspace is whose.
import { z } from 'zod'
import { lazyZodSchema } from '../../schema/lazy-zod-schema'
import {
  MAX_TEAM_PICTURE_BYTES,
  MAX_TEAM_PICTURES_PER_CALL,
  MAX_TEAM_WORKSPACES_PER_CALL
} from '../../team/team-pictures'

export const TeamSetPictureParams = lazyZodSchema(() =>
  z.object({
    jpeg: z
      .string()
      .min(1)
      .max(Math.ceil(MAX_TEAM_PICTURE_BYTES / 3) * 4)
  })
)

export const TeamPicturesReadParams = lazyZodSchema(() =>
  z.object({
    people: z
      .array(
        z.object({
          id: z.string().min(1).max(64),
          /** The version the client already shows. */
          has: z.string().max(64).optional()
        })
      )
      .max(MAX_TEAM_PICTURES_PER_CALL)
  })
)

export const TeamWorkspacesDescribeParams = lazyZodSchema(() =>
  // An id holds the folder's whole path.
  z.object({
    workspaces: z.array(z.string().min(1).max(8192)).max(MAX_TEAM_WORKSPACES_PER_CALL)
  })
)
