import type { TeamWorkspaceMaker } from '#shared/team/team-pictures'
import type { TeamSession } from './team-terminals'

type Person = NonNullable<TeamWorkspaceMaker['madeBy']>

/** Each person once: whoever made the workspace, then whoever started a session in it. */
export function teamWorkspacePeople(
  maker: TeamWorkspaceMaker['madeBy'],
  sessions: readonly Pick<TeamSession, 'owner' | 'access'>[]
): Person[] {
  const people = new Map<string, Person>()
  if (maker) {
    people.set(maker.id, maker)
  }
  for (const { owner, access } of sessions) {
    if (owner && !people.has(owner.id)) {
      people.set(owner.id, { ...owner, isYou: access === 'own' })
    }
  }
  return [...people.values()]
}
