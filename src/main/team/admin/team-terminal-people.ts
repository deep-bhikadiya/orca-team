// Orca Team: names who started the terminals someone sees in their tabs. Handles are unguessable and sent
// only with the projects a person has, so knowing one is enough to be told whose it is.
import type { TeamTerminal } from '../../../shared/team/team-records'
import type { TeamDirectory } from '../authz/team-directory'
import type { TeamUser } from '../store/team-store-types'

export function describeTeamTerminals(
  directory: Pick<TeamDirectory, 'terminalOwner' | 'terminalAccess'>,
  actor: Pick<TeamUser, 'id' | 'role'>,
  terminals: readonly string[]
): TeamTerminal[] {
  return terminals.map((terminal) => {
    const owner = directory.terminalOwner(terminal)
    const access = directory.terminalAccess(actor.id, terminal)
    return {
      terminal,
      owner: owner ? { id: owner.id, displayName: owner.displayName } : null,
      access: access === 'owner' ? 'own' : actor.role === 'member' ? (access ?? 'none') : 'manage'
    }
  })
}
