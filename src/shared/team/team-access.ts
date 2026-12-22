// Orca Team: how a person is told that their access changed.

/** Why someone can't use the team server at all. `signed-out`: only this browser or device lost it. */
export type TeamAccessEnded = 'suspended' | 'removed' | 'signed-out'

const MESSAGES: Record<TeamAccessEnded, string> = {
  suspended: 'Your account on this team server is suspended. Ask a team admin.',
  removed: 'Your account on this team server was removed. Ask a team admin.',
  'signed-out':
    'This sign-in to the team server has ended. Sign in again, or ask a team admin if that fails.'
}

/** The whole refusal: clients with no page of their own for it show this text. */
export const teamAccessEndedMessage = (reason: TeamAccessEnded): string => MESSAGES[reason]

/** The reason behind a refused call, or null when it was refused for something else. */
export function teamAccessEndedIn(message: string): TeamAccessEnded | null {
  for (const reason of ['suspended', 'removed', 'signed-out'] as const) {
    if (message === MESSAGES[reason]) {
      return reason
    }
  }
  return null
}

/** One change to what a person may use, while they keep their account. */
export type TeamAccessChange =
  | { kind: 'project-added' | 'project-removed'; projectId: string; projectName: string }
  | { kind: 'role-changed'; role: 'admin' | 'member' }
  /** Work of theirs that the server stopped because their access to its project ended. */
  | { kind: 'stopped'; what: 'agent' | 'terminal'; name: string | null; projectName: string }

export type TeamAccessNotice = TeamAccessChange & { at: number }

/** The first frame holds everything kept. `cursor` is what a client remembers, to show only newer ones. */
export type TeamAccessNoticesFrame = { notices: TeamAccessNotice[]; cursor: number }
