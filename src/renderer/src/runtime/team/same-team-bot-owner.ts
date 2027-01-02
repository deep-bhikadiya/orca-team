// Orca Team: whether a re-read of a bot or group says the same of whose it is, and of whether that person is still let in.
import { teamBotOwner } from '#shared/team/team-bots'

export function sameTeamBotOwner(a: object, b: object): boolean {
  const before = teamBotOwner(a)
  const after = teamBotOwner(b)
  return (
    before?.id === after?.id &&
    before?.displayName === after?.displayName &&
    before?.isYou === after?.isYou &&
    before?.status === after?.status
  )
}
