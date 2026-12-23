// Orca Team: what the desktop app says when a team server refuses this person.
import type { Translate } from '@/i18n/use-translate'
import type { TeamAccessEnded } from '../../../../../../shared/team/team-access'

/** Null when the refusal isn't about the person's account: Orca's own words fit those. */
export function teamAccessEndedDescription(
  server: string,
  reason: TeamAccessEnded | undefined,
  t: Translate
): string | null {
  switch (reason) {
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
    case undefined:
      return null
  }
}
