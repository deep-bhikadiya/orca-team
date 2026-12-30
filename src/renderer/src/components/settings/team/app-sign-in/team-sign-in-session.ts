// Orca Team: what the app does around a sign-in and a log-out. Signing in itself happens in the main process.
import { refreshRuntimeEnvironmentCatalog } from '@/runtime/rpc/environment-revisions/runtime-environment-pairing-refresh'
import { clearRuntimeCompatibilityCache } from '@/runtime/rpc/compatibility/runtime-compatibility-cache'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { setLeavingTeamServer } from '@/runtime/team/leaving-team-servers'
import { forgetCachedRuntimeHostDetails } from '@/components/settings/runtime-environments/catalog/use-runtime-environment-catalog'
import { remoteServerPairingFailureMessage } from '@/lib/remote-pairing/remote-server-pairing-error-copy'
import { useAppStore } from '@/store/index'
import {
  holdConfirmedDiscards,
  type ConfirmedUnsavedDiscards
} from '@/store/slices/worktrees/teardown/removed-workspace-unsaved-files'
import { currentStartPage } from '@/store/slices/ui/start-page-state'
import { toRuntimeExecutionHostId } from '#shared/execution-host/execution-host'
import type { TeamAppSignInResult } from '#shared/team/app-sign-in/team-app-sign-in'
import { forgetTeamPeople, knownTeamPeople } from '../account/team-access-notices'
import { findUnsentMessages, takeWaitingTexts } from './team-server-leftovers'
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
  const state = useAppStore.getState()
  if (!makeDefault || !(await state.setActiveRuntimeEnvironmentPreference(environment.id))) {
    return false
  }
  // Threads without a project follow a setting of their own. A place the person chose stays.
  if (!useAppStore.getState().settings?.defaultWorktreeHostId) {
    await state.updateSettings({ defaultWorktreeHostId: toRuntimeExecutionHostId(environment.id) })
  }
  reopenEmptyStartPages()
  return true
}

/** A start page keeps the place it was opened for, so an empty one would still start its task on this computer. */
function reopenEmptyStartPages(): void {
  const state = useAppStore.getState()
  const empty = state.startPages.filter(
    (page) => !page.handingOver && currentStartPage(page).draft.text === ''
  )
  empty.forEach(({ id }) => state.closeStartPage(id))
  const shown = empty.find((page) => page.shown)
  // Behind Settings the page opens again by itself.
  if (shown && state.activeView === 'terminal') {
    state.openModal('new-workspace-composer', shown.data)
  }
}

/** Orca keeps a server that has an SSH route. Better to say so before the sign-in on it has ended. */
export function assertTeamServerCanGo(environmentId: string): void {
  const server = useAppStore.getState().runtimeEnvironments.find(({ id }) => id === environmentId)
  if (server?.sshAccess) {
    throw new Error(
      remoteServerPairingFailureMessage({ errorCode: 'sshAccessLinked', message: '' })
    )
  }
}

/** Ends this computer's sign-in on the server, which refuses it from then on. */
export async function endTeamServerSignIn(environmentId: string): Promise<void> {
  setLeavingTeamServer(environmentId, true)
  try {
    await callRuntimeRpc(
      { kind: 'environment', environmentId },
      'team.account.signOut',
      undefined,
      { timeoutMs: 10_000 }
    )
  } catch (error) {
    setLeavingTeamServer(environmentId, false)
    throw error
  }
}

/** Takes the server and what the app kept of it off this computer. Text in `discards` isn't offered again. */
export async function forgetTeamServer(
  environmentId: string,
  discards: ConfirmedUnsavedDiscards | null
): Promise<void> {
  assertTeamServerCanGo(environmentId)
  setLeavingTeamServer(environmentId, true)
  const releaseDiscards = holdConfirmedDiscards(discards ?? undefined)
  const deleteUnsentMessages = findUnsentMessages(environmentId)
  const putWaitingTextsBack = takeWaitingTexts(environmentId)
  try {
    try {
      await window.api.runtimeEnvironments.remove({ selector: environmentId, evenIfDefault: true })
    } catch (error) {
      putWaitingTextsBack()
      throw error
    }
    deleteUnsentMessages()
    forgetCachedRuntimeHostDetails(environmentId)
    forgetTeamPeople(environmentId)
    await refreshRuntimeEnvironmentCatalog()
  } finally {
    releaseDiscards()
    setLeavingTeamServer(environmentId, false)
  }
}
