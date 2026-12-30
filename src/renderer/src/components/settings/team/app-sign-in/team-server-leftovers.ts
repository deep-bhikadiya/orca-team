// Orca Team: what this computer still holds of a person's work on a team server when they leave it. The next
// person here must not find it, and nobody may lose it without being asked.
import { listServerUnsavedFiles } from '@/components/sidebar/host-lifecycle/server-unsaved-files'
import {
  currentUnsavedText,
  flushRemovalPendingEdits,
  lastViewUnsavedFiles,
  unsavedTextViewIds
} from '@/lib/editor/unsaved-files/removal-unsaved-editor-files'
import { getOpenFileExecutionHostId } from '@/lib/workspace/ownership/unified-tab-host-ownership'
import { useAppStore } from '@/store/index'
import { deleteNativeChatComposerDraftsWhere } from '@/store/native-chat/drafts/native-chat-composer-draft-removal'
import type { ConfirmedUnsavedDiscards } from '@/store/slices/worktrees/teardown/removed-workspace-unsaved-files'
import {
  captureWorkspaceChatDraftKeys,
  deleteWorkspaceChatDrafts,
  type WorkspaceChatDraftKeys
} from '@/store/slices/worktrees/teardown/removed-worktree-chat-drafts'
import { countWorkspaceChatDrafts } from '@/store/slices/worktrees/teardown/workspace-chat-draft-count'
import { selectWorktreesByRepo } from '@/store/workspaces/catalog/workspace-record-fields'
import { toRuntimeExecutionHostId } from '#shared/execution-host/execution-host'
import { isRelayedThroughAny } from '#shared/remote-runtime/relay/relayed-wsl-host-id'
import { startPagesWrittenFor } from './team-start-pages'

/**
 * What this window has open and unsaved of the server, by file. Null when nothing at all would be lost: no file of
 * any window, and no unsent chat message or task.
 */
export async function unsavedWorkOn(
  environmentId: string
): Promise<ConfirmedUnsavedDiscards | null> {
  const hostId = toRuntimeExecutionHostId(environmentId)
  const filesThere = new Set(
    useAppStore
      .getState()
      .openFiles.flatMap((file) => (getOpenFileExecutionHostId(file) === hostId ? [file.id] : []))
  )
  // Editors hold the last keystrokes back for a moment.
  flushRemovalPendingEdits(useAppStore.getState(), filesThere)
  const { files, isComplete } = await listServerUnsavedFiles(environmentId)
  const state = useAppStore.getState()
  const open = lastViewUnsavedFiles(state, filesThere)
  const unsent =
    countWorkspaceChatDrafts(chatDraftKeysOn(environmentId)) + startPagesWrittenFor(hostId).length
  if (open.length === 0 && files.size === 0 && isComplete && unsent === 0) {
    return null
  }
  return new Map(
    open.flatMap((file) => {
      const text = currentUnsavedText(state, file)
      return text === undefined
        ? []
        : unsavedTextViewIds(state, file).map((id): [string, string] => [id, text])
    })
  )
}

/**
 * Takes out text that waits for the server without a tab. Once the server is gone, Orca would open it in the
 * next workspace, whoever uses it. The result puts it back.
 */
export function takeWaitingTexts(environmentId: string): () => void {
  const removed = new Set([environmentId])
  const isThere = (id: string | null | undefined): boolean =>
    typeof id === 'string' && (id === environmentId || isRelayedThroughAny(id, removed))
  const waiting = Object.entries(useAppStore.getState().strandedEditorDrafts)
  const pick = (there: boolean): typeof waiting =>
    waiting.flatMap(([workspace, files]): typeof waiting => {
      const picked = files.filter((file) => isThere(file.runtimeEnvironmentId) === there)
      return picked.length > 0 ? [[workspace, picked]] : []
    })
  const taken = pick(true)
  if (taken.length === 0) {
    return () => {}
  }
  useAppStore.setState({ strandedEditorDrafts: Object.fromEntries(pick(false)) })
  return () =>
    useAppStore.setState(({ strandedEditorDrafts }) => {
      const restored = { ...strandedEditorDrafts }
      for (const [workspace, files] of taken) {
        restored[workspace] = [...(restored[workspace] ?? []), ...files]
      }
      return { strandedEditorDrafts: restored }
    })
}

/** Where unsent chat messages for the server are, as long as its workspaces are still listed. */
function chatDraftKeysOn(environmentId: string): WorkspaceChatDraftKeys {
  const executionHostId = toRuntimeExecutionHostId(environmentId)
  const state = useAppStore.getState()
  const rows = Object.values(selectWorktreesByRepo(state)).flat()
  const elsewhere = new Set(
    rows.filter((row) => row.hostId !== executionHostId).map(({ id }) => id)
  )
  return captureWorkspaceChatDraftKeys(
    state,
    // Another server can list the same workspace, and its tabs are found under the same id.
    rows.flatMap(({ id, hostId }) =>
      hostId === executionHostId && !elsewhere.has(id) ? [{ workspaceId: id, executionHostId }] : []
    )
  )
}

/** Finds the unsent chat messages for the server. The result deletes them. */
export function findUnsentMessages(environmentId: string): () => void {
  const keys = chatDraftKeysOn(environmentId)
  return () => {
    deleteWorkspaceChatDrafts(keys)
    // Closed chats, of workspaces that are not listed any more too.
    deleteNativeChatComposerDraftsWhere(
      (_scope, draft) => draft?.owner?.executionHostId === toRuntimeExecutionHostId(environmentId)
    )
  }
}
