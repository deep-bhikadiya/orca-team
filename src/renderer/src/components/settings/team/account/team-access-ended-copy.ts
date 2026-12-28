// Orca Team: what the desktop app says when a team server refuses this person.
import type { Translate } from '@/i18n/use-translate'
import type { TeamAccessEnded } from '../../../../../../shared/team/team-access'
import { teamRefusal } from './team-server-sign-in'

/** Null for a server that isn't a team server: Orca's own words fit those. */
export function teamAccessEndedDescription(
  { id, name: server }: { id: string; name: string },
  reason: TeamAccessEnded | undefined,
  t: Translate
): string | null {
  switch (teamRefusal(id, reason)) {
    case 'suspended':
      return t(
        'settings.teamAccount.ended.suspendedRow',
        'Your account on {{server}} is suspended. Ask a team admin.',
        { server }
      )
    case 'removed':
      return t(
        'settings.teamAccount.ended.removedRow',
        'Your account on {{server}} was removed. Ask a team admin for a new invite.',
        { server }
      )
    case 'signed-out':
      return t(
        'settings.teamAccount.ended.signedOutRow',
        'You are signed out of {{server}}. Re-pair it with a new code from its sign-in page.',
        { server }
      )
    case null:
      return null
  }
}
