// Orca Team: tells people what changed in their access. Kept in memory for a day, so someone whose app
// was closed or reconnecting still hears of it; a server restart forgets what nobody fetched.
import type {
  TeamAccessChange,
  TeamAccessNotice,
  TeamAccessNoticesFrame
} from '../../../shared/team/team-access'
import { parsePaneKey } from '../../../shared/workspace-layout/stable-pane-id'
import type { StoppedTeamWork } from '../accounts/ended-access'
import { isOwnChats } from '../accounts/own-chats'
import type { TeamRuntime } from './team-runtime'

const KEEP_MS = 24 * 60 * 60_000
const KEEP_PER_PERSON = 50

type Listener = (frame: TeamAccessNoticesFrame) => void

export class TeamAccessNotices {
  private readonly kept = new Map<string, TeamAccessNotice[]>()
  private readonly listeners = new Map<string, Set<Listener>>()
  private last = 0

  constructor(private readonly now: () => number = Date.now) {}

  add(userId: string, change: TeamAccessChange): void {
    // Always later than the one before, so a cursor never skips a notice of the same millisecond.
    this.last = Math.max(this.now(), this.last + 1)
    const notice: TeamAccessNotice = { ...change, at: this.last }
    const recent = (this.kept.get(userId) ?? []).filter(({ at }) => at > this.last - KEEP_MS)
    this.kept.set(userId, [...recent, notice].slice(-KEEP_PER_PERSON))
    for (const listener of this.listeners.get(userId) ?? []) {
      listener({ notices: [notice], cursor: notice.at })
    }
  }

  /** Sends everything kept, then every new one. The client drops what it has shown: its transport
   *  repeats the first request after a reconnect, so a cursor in the request would be out of date. */
  watch(userId: string, listener: Listener): () => void {
    const cursor = Math.max(this.now(), this.last)
    const kept = (this.kept.get(userId) ?? []).filter(({ at }) => at > cursor - KEEP_MS)
    listener({ notices: kept, cursor })
    const watching = this.listeners.get(userId) ?? new Set<Listener>()
    this.listeners.set(userId, watching.add(listener))
    return () => {
      watching.delete(listener)
      if (watching.size === 0 && this.listeners.get(userId) === watching) {
        this.listeners.delete(userId)
      }
    }
  }
}

type ProjectNames = {
  parts: { catalog: { listRepos: () => readonly { id: string; displayName: string }[] } }
  listFolderWorkspaces: () => readonly { id: string; name: string }[]
}

/** What people call a project (a repo id, or `folder:<id>`); null for one that is gone. */
export function teamProjectName(runtime: ProjectNames, projectId: string): string | null {
  return (
    runtime.parts.catalog.listRepos().find((repo) => repo.id === projectId)?.displayName ??
    runtime.listFolderWorkspaces().find((folder) => `folder:${folder.id}` === projectId)?.name ??
    (isOwnChats(projectId) ? 'Chats without a project' : null)
  )
}

/** Changes someone's role, then tells them if it is a new one. */
export async function withRoleNotice<T>(
  team: Pick<TeamRuntime, 'directory' | 'notices'>,
  { userId, role }: { userId: string; role: 'admin' | 'member' },
  change: () => Promise<T>
): Promise<T> {
  const before = team.directory.user(userId)?.role
  const result = await change()
  if (before !== role) {
    team.notices.add(userId, { kind: 'role-changed', role })
  }
  return result
}

/** Makes an admin's change to one member's project, then tells them if it gave or took something. */
export async function withProjectNotice<T>(
  team: Pick<TeamRuntime, 'directory' | 'notices'>,
  runtime: ProjectNames,
  kind: 'project-added' | 'project-removed',
  { userId, projectId }: { userId: string; projectId: string },
  change: () => Promise<T>
): Promise<T> {
  const had = team.directory.projectsOf(userId).has(projectId)
  const projectName = teamProjectName(runtime, projectId)
  const result = await change()
  // The owner and admins have every project, whatever they are granted.
  if (
    projectName !== null &&
    had === (kind === 'project-removed') &&
    team.directory.user(userId)?.role === 'member'
  ) {
    team.notices.add(userId, { kind, projectId, projectName })
  }
  return result
}

/** Tells someone which of their agents and terminals stopped because they lost the project. */
export function addStoppedNotices(
  notices: TeamAccessNotices,
  userId: string,
  work: readonly StoppedTeamWork[],
  projectName: (projectId: string) => string | null
): void {
  for (const { key, project } of work) {
    const name = projectName(project)
    if (name !== null) {
      // A terminal is known by its pane, a chat by its own id.
      const what = parsePaneKey(key) ? 'terminal' : 'agent'
      notices.add(userId, { kind: 'stopped', what, name: null, projectName: name })
    }
  }
}
