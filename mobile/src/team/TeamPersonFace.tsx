// Orca Team: one person's face where their work is named, outside the team pages.
import { TeamFace } from './TeamFace'
import { useTeamPictures, type PhoneTeam } from './use-team'

type Props = { person: { id: string; displayName: string }; size: number }

/** Asks for this person's picture only; everywhere it shows shares the answer. */
export function TeamPersonFace({ team, person, size }: Props & { team: PhoneTeam }) {
  const picture = useTeamPictures(team, [person.id]).get(person.id)
  return <TeamFace userId={person.id} name={person.displayName} picture={picture} size={size} />
}
