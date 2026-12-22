// Orca Team: tells a signed-in person what an admin changed in their access, as it happens and, after
// a reconnect or a closed app, what they missed.
import { useEffect } from 'react'
import { toast } from 'sonner'
import { translate } from '@/i18n/i18n'
import { subscribeRuntimeRpc } from '@/runtime/rpc/subscriptions/runtime-rpc-subscribe'
import { getRuntimeTargetHostId } from '@/runtime/rpc/targets/runtime-client-target'
import { useAppStore } from '@/store/index'
import { getRepoIdFromWorktreeId } from '../../../../../../shared/worktree/id'
import type { RuntimeClientTarget } from '../../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import type {
  TeamAccessNotice,
  TeamAccessNoticesFrame
} from '../../../../../../shared/team/team-access'
import { useTeamHosts } from '../use-team-host'

const REOPEN_FIRST_MS = 1_000
const REOPEN_MAX_MS = 60_000

const cursorKey = (target: RuntimeClientTarget, userId: string): string =>
  `orca.team.accessSeen.${getRuntimeTargetHostId(target)}.${userId}`

export function useTeamAccessNotices(enabled: boolean): void {
  const hosts = useTeamHosts(enabled)
  useEffect(() => {
    const stops = hosts.map(({ target, me }) => watchAccess(target, me.user.id))
    return () => stops.forEach((stop) => stop())
  }, [hosts])
}

function watchAccess(target: RuntimeClientTarget, userId: string): () => void {
  const key = cursorKey(target, userId)
  // Null on a first visit, which has nothing to catch up on.
  const seen = (): number | null => Number(localStorage.getItem(key)) || null
  let stopped = false
  let opened: { unsubscribe: () => void } | null = null
  let timer: ReturnType<typeof setTimeout> | undefined
  let wait = REOPEN_FIRST_MS

  const reopen = (): void => {
    opened?.unsubscribe()
    opened = null
    clearTimeout(timer)
    if (!stopped) {
      timer = setTimeout(open, wait)
      wait = Math.min(wait * 2, REOPEN_MAX_MS)
    }
  }
  const open = (): void => {
    subscribeRuntimeRpc(
      target,
      'team.account.watchAccess',
      { since: seen() },
      {
        onEvent: (result) => {
          wait = REOPEN_FIRST_MS
          // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: this method emits only these frames.
          const { notices, cursor } = result as TeamAccessNoticesFrame
          // A transport that reconnects by itself asks with its first cursor again.
          const last = seen() ?? 0
          for (const notice of notices.filter(({ at }) => at > last)) {
            showNotice(notice)
            void leaveLostProject(notice)
          }
          localStorage.setItem(key, String(Math.max(last, cursor)))
        },
        onError: reopen,
        onClose: reopen
      }
    ).then((handle) => {
      if (stopped) {
        handle.unsubscribe()
      } else {
        opened = handle
      }
    }, reopen)
  }

  open()
  return () => {
    stopped = true
    clearTimeout(timer)
    opened?.unsubscribe()
  }
}

/** Closes the open project if this change took it away: its tabs would stay as an empty page. */
async function leaveLostProject(notice: TeamAccessNotice): Promise<void> {
  const demoted = notice.kind === 'role-changed' && notice.role === 'member'
  if (notice.kind !== 'project-removed' && !demoted) {
    return
  }
  if (demoted) {
    // The notice names no projects, so what is left of the list decides.
    await useAppStore.getState().fetchReposForAllHosts()
  }
  const { activeWorktreeId, repos, folderWorkspaces, setActiveWorktree } = useAppStore.getState()
  if (!activeWorktreeId) {
    return
  }
  const folder = activeWorktreeId.startsWith('folder:') ? activeWorktreeId.split('::')[0] : null
  const open = folder ?? getRepoIdFromWorktreeId(activeWorktreeId)
  const lost =
    notice.kind === 'project-removed'
      ? open === notice.projectId
      : !repos.some(({ id }) => id === open) &&
        !folderWorkspaces.some(({ id }) => `folder:${id}` === open)
  if (lost) {
    setActiveWorktree(null)
  }
}

function showNotice(notice: TeamAccessNotice): void {
  const id = `team-access-${notice.at}`
  // Something taken away stays until it is closed: the person may be away from the screen.
  const lost = { id, duration: Infinity }
  switch (notice.kind) {
    case 'project-added':
      toast(
        translate('settings.teamAccount.access.added', 'You now have access to {{project}}', {
          project: notice.projectName
        }),
        { id }
      )
      return
    case 'project-removed':
      toast(
        translate(
          'settings.teamAccount.access.removed',
          'You no longer have access to {{project}}',
          {
            project: notice.projectName
          }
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
        notice.role === 'admin'
          ? translate('settings.teamAccount.access.admin', 'You are now a team admin')
          : translate('settings.teamAccount.access.member', 'You are now a team member'),
        notice.role === 'admin'
          ? { id }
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
      toast(translate('settings.teamAccount.access.stopped', '{{name}} was stopped', { name }), {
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
