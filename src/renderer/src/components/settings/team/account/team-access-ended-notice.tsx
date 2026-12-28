// Orca Team: tells someone in the desktop app that a team server no longer lets them in, and why.
// The browser has a page of its own for this (`web/team`).
import React, { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { isWebClientLocation } from '@/app-shell/platform/web-client-location'
import { RuntimeRepairDialog } from '@/components/runtime-access/RuntimeRepairDialog'
import { translate } from '@/i18n/i18n'
import { useRuntimeStatusByEnvironmentId } from '@/store/slices/runtime-status/views/use-runtime-status-view'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import {
  isRuntimeHostPairingRefused,
  type RuntimeEnvironmentStatus
} from '../../../../../../shared/remote-runtime/host-status/runtime-host-status'
import type { TeamAccessEnded } from '../../../../../../shared/team/team-access'
import { teamRefusal } from './team-server-sign-in'

type Server = { id: string; name: string }

/** The dialog that its button opens, for the caller to show. */
export function useTeamAccessEndedNotice(enabled: boolean): React.JSX.Element | null {
  const statuses = useRuntimeStatusByEnvironmentId()
  const environments = useAppStoreKey('runtimeEnvironments')
  const shown = useRef(new Map<string, TeamAccessEnded>())
  const [signingInTo, setSigningInTo] = useState<Server | null>(null)
  useEffect(() => {
    if (!enabled || isWebClientLocation()) {
      return
    }
    syncNotices(shown.current, environments, statuses, setSigningInTo)
  }, [enabled, environments, statuses])
  return (
    signingInTo && (
      <RuntimeRepairDialog
        open
        onOpenChange={(open) => !open && setSigningInTo(null)}
        environmentId={signingInTo.id}
        name={signingInTo.name}
      />
    )
  )
}

function syncNotices(
  shown: Map<string, TeamAccessEnded>,
  environments: readonly Server[],
  statuses: ReadonlyMap<string, RuntimeEnvironmentStatus>,
  onSignIn: (server: Server) => void
): void {
  const ended = new Map(
    environments.flatMap(({ id, name }) => {
      const reason = endedReason(id, statuses.get(id))
      return reason ? [[id, { name, reason }] as const] : []
    })
  )
  for (const id of shown.keys()) {
    if (!ended.has(id)) {
      shown.delete(id)
      toast.dismiss(toastId(id))
    }
  }
  for (const [id, { name, reason }] of ended) {
    if (shown.get(id) !== reason) {
      shown.set(id, reason)
      showEnded({ id, name }, reason, onSignIn)
    }
  }
}

const toastId = (environmentId: string): string => `team-access-ended-${environmentId}`

function endedReason(
  environmentId: string,
  entry: RuntimeEnvironmentStatus | undefined
): TeamAccessEnded | null {
  if (!isRuntimeHostPairingRefused(entry) || entry?.snapshot?.blockedReason !== 'access-revoked') {
    return null
  }
  return teamRefusal(environmentId, entry.snapshot.teamAccessEnded)
}

function showEnded(
  target: Server,
  reason: TeamAccessEnded,
  onSignIn: (server: Server) => void
): void {
  const server = target.name
  const copy = {
    suspended: [
      translate('settings.teamAccount.ended.suspended', 'Your account on {{server}} is suspended', {
        server
      }),
      translate(
        'settings.teamAccount.ended.suspendedDetail',
        'Ask a team admin. Once they let you back in, you can sign in here again.'
      )
    ],
    removed: [
      translate('settings.teamAccount.ended.removed', 'Your account on {{server}} was removed', {
        server
      }),
      translate(
        'settings.teamAccount.ended.removedDetail',
        'If you still need it, ask a team admin for a new invite.'
      )
    ],
    'signed-out': [
      translate('settings.teamAccount.ended.signedOut', 'You are signed out of {{server}}', {
        server
      }),
      translate(
        'settings.teamAccount.ended.signInAgainDetail',
        "Sign in again to use it here. If you can't sign in, ask a team admin."
      )
    ]
  }[reason]
  toast(copy[0], {
    id: toastId(target.id),
    duration: Infinity,
    description: copy[1],
    action:
      reason === 'signed-out'
        ? {
            label: translate('settings.teamAccount.ended.signInAgain', 'Sign in again'),
            onClick: () => onSignIn(target)
          }
        : undefined
  })
}
