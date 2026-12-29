// Orca Team: tells a signed-in person what an admin changed in their access, as it happens and, after
// a reconnect or a closed app, what they missed.
import { useEffect } from 'react'
import { toast } from 'sonner'
import { isWebClientLocation } from '@/app-shell/platform/web-client-location'
import { translate } from '@/i18n/i18n'
import { subscribeRuntimeRpc } from '@/runtime/rpc/subscriptions/runtime-rpc-subscribe'
import { getRuntimeTargetHostId } from '@/runtime/rpc/targets/runtime-client-target'
import { useAppStore } from '@/store/index'
import { subscribeAppStoreKeys } from '@/store/use-app-store-keys'
import { rememberTeamPerson } from '@/web/team/team-access-ended'
import { toRuntimeExecutionHostId } from '../../../../../../shared/execution-host/execution-host'
import { getRepoIdFromWorktreeId } from '../../../../../../shared/worktree/id'
import type { RuntimeClientTarget } from '../../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import type {
  TeamAccessNotice,
  TeamAccessNoticesFrame
} from '../../../../../../shared/team/team-access'
import { useTeamHosts } from '../use-team-host'
import { teamNoticeTitle } from './team-notice-title'

const REOPEN_FIRST_MS = 1_000
const REOPEN_MAX_MS = 60_000
const LIST_REFRESH_MS = 30_000
/** Longer than usual: it can come up while Orca is still opening. */
const GOOD_NEWS_MS = 10_000

const cursorKey = (target: RuntimeClientTarget, userId: string): string =>
  `orca.team.accessSeen.${getRuntimeTargetHostId(target)}.${userId}`

const cursorPrefix = (environmentId: string): string =>
  `orca.team.accessSeen.${toRuntimeExecutionHostId(environmentId)}.`

/** The ids of everyone who signed in to this server here before. */
export function knownTeamPeople(environmentId: string): string[] {
  const prefix = cursorPrefix(environmentId)
  return Object.keys(localStorage).flatMap((key) =>
    key.startsWith(prefix) ? [key.slice(prefix.length)] : []
  )
}

/** Whether someone signed in to this server as a team member or admin here before. */
export function wasTeamServer(environmentId: string): boolean {
  return knownTeamPeople(environmentId).length > 0
}

export function forgetTeamPeople(environmentId: string): void {
  for (const person of knownTeamPeople(environmentId)) {
    localStorage.removeItem(`${cursorPrefix(environmentId)}${person}`)
  }
}

export function useTeamAccessNotices(enabled: boolean): void {
  const hosts = useTeamHosts(enabled)
  useEffect(() => {
    if (hosts[0] && isWebClientLocation()) {
      rememberTeamPerson(hosts[0].me.user.id)
    }
    const stops = hosts.map(({ target, me }) => watchAccess(target, me.user.id))
    return () => stops.forEach((stop) => stop())
  }, [hosts])
}

/** A browser's local stream ends without a word when its connection drops; the same server as an
 *  environment says so. */
async function reportingTarget(target: RuntimeClientTarget): Promise<RuntimeClientTarget> {
  if (target.kind !== 'local') {
    return target
  }
  const [server] = await window.api.runtimeEnvironments.list()
  return server ? { kind: 'environment', environmentId: server.id } : target
}

function watchAccess(target: RuntimeClientTarget, userId: string): () => void {
  const key = cursorKey(target, userId)
  const seen = (): number | null => Number(localStorage.getItem(key)) || null
  let stopped = false
  let opened: { unsubscribe: () => void } | null = null
  let timer: ReturnType<typeof setTimeout> | undefined
  let wait = REOPEN_FIRST_MS

  const reopen = (): void => {
    const previous = opened
    opened = null
    previous?.unsubscribe()
    clearTimeout(timer)
    if (!stopped) {
      timer = setTimeout(start, wait)
      wait = Math.min(wait * 2, REOPEN_MAX_MS)
    }
  }
  const open = async (): Promise<void> => {
    const handle = await subscribeRuntimeRpc(
      await reportingTarget(target),
      'team.account.watchAccess',
      {},
      {
        onEvent: (result) => {
          wait = REOPEN_FIRST_MS
          // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: this method emits only these frames.
          const { notices, cursor } = result as TeamAccessNoticesFrame
          const last = seen()
          // A first visit has nothing to catch up on.
          for (const notice of last === null ? [] : latestOnly(notices, last)) {
            showNotice(target, notice)
            leaveLostProject(notice)
          }
          localStorage.setItem(key, String(Math.max(last ?? 0, cursor)))
        },
        onError: reopen,
        onClose: reopen
      }
    )
    if (stopped) {
      handle.unsubscribe()
    } else {
      opened = handle
    }
  }
  const start = (): void => void open().catch(reopen)

  start()
  return () => {
    stopped = true
    clearTimeout(timer)
    opened?.unsubscribe()
  }
}

/** What is new since `last`, without what a later change to the same project or role undid. */
function latestOnly(notices: readonly TeamAccessNotice[], last: number): TeamAccessNotice[] {
  const latest = new Map<string, TeamAccessNotice>()
  for (const notice of notices.filter(({ at }) => at > last)) {
    const subject =
      notice.kind === 'stopped'
        ? `stopped:${notice.at}`
        : notice.kind === 'role-changed'
          ? 'role'
          : `project:${notice.projectId}`
    latest.set(subject, notice)
  }
  return [...latest.values()]
}

/** Closes the open project once this change has taken it off the list: its tabs would stay as an
 *  empty page. */
function leaveLostProject(notice: TeamAccessNotice): void {
  const takesAway =
    notice.kind === 'project-removed' ||
    (notice.kind === 'role-changed' && notice.role === 'member')
  if (!takesAway || leaveIfUnlisted()) {
    return
  }
  // The list refreshes on its own after the reconnect that comes with the change.
  const stop = subscribeAppStoreKeys(['repos', 'folderWorkspaces'], () => {
    if (leaveIfUnlisted()) {
      stop()
    }
  })
  setTimeout(stop, LIST_REFRESH_MS)
}

function leaveIfUnlisted(): boolean {
  const { activeWorktreeId, repos, folderWorkspaces, setActiveWorktree } = useAppStore.getState()
  if (!activeWorktreeId) {
    return false
  }
  const listed = activeWorktreeId.startsWith('folder:')
    ? folderWorkspaces.some(({ id }) => activeWorktreeId.split('::')[0] === `folder:${id}`)
    : repos.some(({ id }) => id === getRepoIdFromWorktreeId(activeWorktreeId))
  if (!listed) {
    setActiveWorktree(null)
  }
  return !listed
}

function showNotice(target: RuntimeClientTarget, notice: TeamAccessNotice): void {
  const id = `team-access-${notice.at}`
  const titled = (title: string): string => teamNoticeTitle(target, title)
  // Something taken away stays until it is closed: the person may be away from the screen.
  const lost = { id, duration: Infinity }
  switch (notice.kind) {
    case 'project-added':
      toast(
        titled(
          translate('settings.teamAccount.access.added', 'You now have access to {{project}}', {
            project: notice.projectName
          })
        ),
        { id, duration: GOOD_NEWS_MS }
      )
      return
    case 'project-removed':
      toast(
        titled(
          translate(
            'settings.teamAccount.access.removed',
            'You no longer have access to {{project}}',
            {
              project: notice.projectName
            }
          )
        ),
        {
          ...lost,
          description: translate(
            'settings.teamAccount.access.removedDetail',
            'Its open tabs were closed. If you still need it, ask a team admin.'
          )
        }
      )
      return
    case 'role-changed':
      toast(
        titled(
          notice.role === 'admin'
            ? translate('settings.teamAccount.access.admin', 'You are now a team admin')
            : translate('settings.teamAccount.access.member', 'You are now a team member')
        ),
        notice.role === 'admin'
          ? { id, duration: GOOD_NEWS_MS }
          : {
              ...lost,
              description: translate(
                'settings.teamAccount.access.memberDetail',
                'You see only the projects you were given. If you need others, ask a team admin.'
              )
            }
      )
      return
    case 'stopped': {
      const name =
        notice.name ??
        (notice.what === 'agent'
          ? translate('settings.teamAccount.access.agent', 'Your agent')
          : translate('settings.teamAccount.access.terminal', 'Your terminal'))
      const stopped = translate('settings.teamAccount.access.stopped', '{{name}} was stopped', {
        name
      })
      toast(titled(stopped), {
        ...lost,
        description: translate(
          'settings.teamAccount.access.stoppedDetail',
          'Your access to {{project}} ended. If you still need it, ask a team admin.',
          { project: notice.projectName }
        )
      })
    }
  }
}
