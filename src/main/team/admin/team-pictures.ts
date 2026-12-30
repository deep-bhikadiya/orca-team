// Orca Team: checks a new profile picture, and who may see whose.
import { detectImageFileSignature } from '#shared/file-content/image-file-signature'
import { readRasterImageDimensions } from '#shared/file-preview/raster-image-dimensions'
import {
  MAX_TEAM_PICTURE_BYTES,
  TEAM_PICTURE_SIZE,
  type TeamPicture
} from '#shared/team/team-pictures'
import type { TeamDirectory } from '../authz/team-directory'
import type { TeamStoreRemote } from '../store/team-store-ops'
import type { TeamUser } from '../store/team-store-types'

const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/

/** The app sends every picture at one size, so anything else did not come from it. */
export function isTeamPicture(jpeg: string): boolean {
  if (jpeg.length % 4 !== 0 || !BASE64.test(jpeg)) {
    return false
  }
  const bytes = Buffer.from(jpeg, 'base64')
  const size = readRasterImageDimensions(bytes)
  return (
    bytes.byteLength <= MAX_TEAM_PICTURE_BYTES &&
    detectImageFileSignature(bytes)?.mimeType === 'image/jpeg' &&
    // A picture that was cut short on its way has no end marker.
    bytes.at(-2) === 0xff &&
    bytes.at(-1) === 0xd9 &&
    size?.width === TEAM_PICTURE_SIZE &&
    size.height === TEAM_PICTURE_SIZE
  )
}

/** Members see the pictures of people they share a project with; the owner and admins have every project. */
export function maySeePicture(
  directory: Pick<TeamDirectory, 'user' | 'projectsOf'>,
  actor: Pick<TeamUser, 'id' | 'role'>,
  userId: string
): boolean {
  const person = directory.user(userId)
  if (userId === actor.id || actor.role !== 'member') {
    return person !== undefined
  }
  const mine = directory.projectsOf(actor.id)
  if (!person || person.status === 'removed' || mine.size === 0) {
    return false
  }
  return person.role !== 'member' || !mine.isDisjointFrom(directory.projectsOf(userId))
}

/** A person the caller may not see reads like one without a picture. */
export async function readTeamPictures(
  { directory, store }: { directory: TeamDirectory; store: TeamStoreRemote },
  actor: TeamUser,
  people: readonly { id: string; has?: string }[]
): Promise<TeamPicture[]> {
  const shown = people.filter(({ id }) => maySeePicture(directory, actor, id))
  const found = new Map(
    (await store.listUserPictures(shown.map(({ id }) => id))).map((one) => [one.userId, one])
  )
  return people.map(({ id, has }) => {
    const picture = found.get(id)
    if (!picture) {
      return { id, version: null }
    }
    const { version, jpeg } = picture
    return has === version ? { id, version } : { id, version, jpeg }
  })
}
