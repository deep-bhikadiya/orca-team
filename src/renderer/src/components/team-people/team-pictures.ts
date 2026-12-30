// Orca Team: people's profile pictures, as their team server last gave them.
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import type { RuntimeClientTarget } from '#shared/remote-runtime/host-catalog/runtime-client-target'
import { MAX_TEAM_PICTURES_PER_CALL, type TeamPicture } from '#shared/team/team-pictures'
import { TeamLookup, useTeamLookup } from './team-lookup'

type KnownPicture = { version: string; src: string } | null

const shown = (version: string, jpeg: string): KnownPicture => ({
  version,
  src: `data:image/jpeg;base64,${jpeg}`
})

const pictures = new TeamLookup<KnownPicture>({
  maxPerCall: MAX_TEAM_PICTURES_PER_CALL,
  read: async (target, ids, known) => {
    const answer = await callRuntimeRpc<{ pictures: TeamPicture[] }>(
      target,
      'team.pictures.read',
      { people: ids.map((id) => ({ id, has: known.get(id)?.version })) },
      { timeoutMs: 20_000, background: true }
    )
    return new Map(
      answer.pictures.flatMap(({ id, version, jpeg }): [string, KnownPicture][] => {
        if (version === null) {
          return [[id, null]]
        }
        return jpeg ? [[id, shown(version, jpeg)]] : []
      })
    )
  }
})

/** An address for an image; undefined for someone without a picture. */
export function useTeamPicture(
  target: RuntimeClientTarget | null,
  userId: string | null | undefined
): string | undefined {
  return useTeamLookup(pictures, target, userId)?.src
}

/** Shows a person's own new picture at once, everywhere in this window. */
export function noteTeamPicture(
  target: RuntimeClientTarget,
  userId: string,
  picture: { version: string; jpeg: string } | null
): void {
  pictures.set(target, userId, picture && shown(picture.version, picture.jpeg))
}

export const forgetTeamPictures = (): void => pictures.forget()
