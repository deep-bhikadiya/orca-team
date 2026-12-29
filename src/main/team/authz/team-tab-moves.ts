// Orca Team: who may read a chat, and the account its agent runs under, follow from its project. So nobody moves
// a chat's tab to another project, owner and admins included. Its agent would go on in the old one, while the
// people of the new one read it and write to it.
import { activeTeamDirectory } from './team-directory'
import { projectOfWorktree } from './team-project-ids'

const projectOf = (workspace: string): string | undefined =>
  projectOfWorktree(workspace.replace(/^worktree:/, ''))

export function takesChatOutOfProject(tabKind: string, from: string, to: string): boolean {
  return (
    tabKind === 'agent-session' &&
    activeTeamDirectory() !== null &&
    projectOf(from) !== projectOf(to)
  )
}
