// Orca Team: what the app does around a sign-in and a log-out. Signing in itself happens in the main process.
import { refreshRuntimeEnvironmentCatalog } from '@/runtime/rpc/environment-revisions/runtime-environment-pairing-refresh'
import { clearRuntimeCompatibilityCache } from '@/runtime/rpc/compatibility/runtime-compatibility-cache'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { getOpenFileExecutionHostId } from '@/lib/workspace/ownership/unified-tab-host-ownership'
import {
  flushRemovalPendingEdits,
  lastViewUnsavedFiles
} from '@/components/editor/save/flush/removal-unsaved-editor-files'
import { forgetCachedRuntimeHostDetails } from '@/components/settings/runtime-environments/catalog/use-runtime-environment-catalog'
import { useAppStore } from '@/store/index'
import { toRuntimeExecutionHostId } from '../../../../../../shared/execution-host/execution-host'
import type { TeamAppSignInResult } from '../../../../../../shared/team/app-sign-in/team-app-sign-in'
import { forgetTeamPeople, knownTeamPeople } from '../account/team-access-notices'
import { rememberTeamServerAddress } from './team-sign-in-request'

/** Who used each saved server here, so that nobody is signed in on top of what someone else has open. */
export const knownPeopleByServer = (): Record<string, string[]> =>
  Object.fromEntries(
    useAppStore.getState().runtimeEnvironments.map(({ id }) => [id, knownTeamPeople(id)])
  )

/** Shows the server in the app. Resolves to whether new projects open there from now on. */
export async function adoptTeamServer(
  { environment, origin }: Extract<TeamAppSignInResult, { ok: true }>,
  makeDefault: boolean
): Promise<boolean> {
  clearRuntimeCompatibilityCache(environment.id)
  await refreshRuntimeEnvironmentCatalog()
  await useAppStore.getState().readRuntimeHostStatusSnapshots()
  rememberTeamServerAddress(origin)
  return (
    makeDefault &&
    (await useAppStore.getState().setActiveRuntimeEnvironmentPreference(environment.id))
  )
}

export function hasUnsavedFilesOn(environmentId: string): boolean {
  const hostId = toRuntimeExecutionHostId(environmentId)
  const filesThere = new Set(
    useAppStore
      .getState()
      .openFiles.flatMap((file) => (getOpenFileExecutionHostId(file) === hostId ? [file.id] : []))
  )
  // Editors hold the last keystrokes back for a moment.
  flushRemovalPendingEdits(useAppStore.getState(), filesThere)
  return lastViewUnsavedFiles(useAppStore.getState(), filesThere).length > 0
}

const leaving = new Set<string>()

/** Whether the person is logging out of this server right now: its refusal is no news to them. */
export const isLeavingTeamServer = (environmentId: string): boolean => leaving.has(environmentId)

/** Ends this computer's sign-in on the server, which refuses it from then on. */
export async function endTeamServerSignIn(environmentId: string): Promise<void> {
  leaving.add(environmentId)
  try {
    await callRuntimeRpc(
      { kind: 'environment', environmentId },
      'team.account.signOut',
      undefined,
      { timeoutMs: 10_000 }
    )
  } catch (error) {
    leaving.delete(environmentId)
    throw error
  }
}

/** Takes the server and what the app kept of it off this computer. */
export async function forgetTeamServer(environmentId: string): Promise<void> {
  leaving.add(environmentId)
  try {
    const { settings, setActiveRuntimeEnvironmentPreference } = useAppStore.getState()
    if (settings?.activeRuntimeEnvironmentId === environmentId) {
      // The main process keeps the default host from being removed.
      await setActiveRuntimeEnvironmentPreference(null)
    }
    await window.api.runtimeEnvironments.remove({ selector: environmentId })
    forgetCachedRuntimeHostDetails(environmentId)
    forgetTeamPeople(environmentId)
    await refreshRuntimeEnvironmentCatalog()
  } finally {
    leaving.delete(environmentId)
  }
}
