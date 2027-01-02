// Orca Team: with ORCA_TEAM_OWN_VIEW=1, programs of members and of chats start in a view of the server that
// holds only their projects, their home and the system's programs. The rest is not there at all, and neither
// are other people's programs. bubblewrap makes the view after the change of account, so the server needs
// no more rights for it. Folder rights stay as they are: a view hides, they refuse.
import { dirname, join } from 'node:path'
import {
  BOT_SKILLS,
  PEOPLE_ROOT,
  PROJECT_ROOTS,
  PROJECT_SHELVES,
  QUESTIONS_ACCOUNT,
  isProjectAccount,
  personFolder,
  personTmp
} from './account-launch'
import type { OwnViews } from './own-view-launch'

export const BWRAP = '/usr/bin/bwrap'

const each = (option: string, paths: readonly string[]): string[] =>
  paths.flatMap((path) => [option, path, path])

/** What goes before a program, up to where its own options and `--` follow. */
function view(
  account: number,
  folders: readonly string[],
  tmp: string,
  hasSignIns: boolean
): string[] {
  const shared = [...(hasSignIns ? ['.sign-ins'] : []), '.chats'].map((name) =>
    join(PEOPLE_ROOT, name)
  )
  const given = [
    ...['.tools', join('.github', String(account))].map((name) => join(PEOPLE_ROOT, name)),
    BOT_SKILLS
  ]
  return [
    BWRAP,
    '--unshare-user',
    '--unshare-pid',
    '--unshare-ipc',
    '--disable-userns',
    ...each('--ro-bind', ['/usr', '/opt', '/etc', '/var']),
    ...['bin', 'sbin', 'lib', 'lib64'].flatMap((name) => ['--symlink', `usr/${name}`, `/${name}`]),
    '--proc',
    '/proc',
    '--dev',
    '/dev',
    '--tmpfs',
    '/run',
    ...each('--ro-bind-try', ['/sys/fs/cgroup']),
    '--bind',
    tmp,
    '/tmp',
    ...each('--bind-try', shared),
    ...each('--ro-bind-try', given),
    ...each('--bind', [personFolder(account)]),
    // An outer folder first: it would cover what is in it.
    ...each('--bind-try', [...new Set(folders)].toSorted()),
    '--remount-ro',
    '/'
  ]
}

export const ownView = (account: number, folders: readonly string[]): string[] =>
  view(account, folders, personTmp(account), isProjectAccount(account))

/** For Orca's own Git, which also makes and moves project folders. It may pass through the places for them
 *  but can't list those, so a hook in a project finds no more there than a chat does, and not the team's sign-ins. */
export const gitView = (account: number): string[] => view(account, PROJECT_ROOTS, '/tmp', false)

export function ownViews(deps: {
  people: ReadonlyMap<string, number>
  projects: ReadonlyMap<string, number>
  roleOf: (userId: string) => string | undefined
  peopleOf: (project: string) => readonly string[]
  openFor: (project: string) => readonly string[]
}): OwnViews {
  const folders = new Map<string, readonly string[]>()
  for (const project of deps.projects.keys()) {
    folders.set(project, deps.openFor(project))
  }
  const withParents = (projects: readonly string[]): string[] => {
    const own = projects.flatMap((project) => folders.get(project) ?? [])
    const others = [...folders].flatMap(([project, paths]) =>
      projects.includes(project) ? [] : paths
    )
    // Where a project keeps its worktrees, so that new ones show up in a terminal that is open already.
    const parents = own
      .map((path) => dirname(path))
      .filter(
        (parent) =>
          PROJECT_SHELVES.includes(dirname(parent)) &&
          !others.some((path) => path.startsWith(`${parent}/`))
      )
    return [...own, ...parents]
  }
  const views: OwnViews = { [QUESTIONS_ACCOUNT]: ownView(QUESTIONS_ACCOUNT, []) }
  for (const [project, account] of deps.projects) {
    views[account] = ownView(account, withParents([project]))
  }
  for (const [userId, account] of deps.people) {
    const role = deps.roleOf(userId)
    const isFree = role === 'owner' || role === 'admin'
    views[account] = isFree
      ? null
      : ownView(
          account,
          withParents(
            [...deps.projects.keys()].filter((project) => deps.peopleOf(project).includes(userId))
          )
        )
  }
  return views
}
