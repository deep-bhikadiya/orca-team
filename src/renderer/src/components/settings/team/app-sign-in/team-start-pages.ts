// Orca Team: a start page keeps the place it was opened for, so it has to follow a sign-in and a log-out.
import { useAppStore } from '@/store/index'
import { deleteNativeChatComposerDraft } from '@/store/native-chat/drafts/native-chat-composer-draft-removal'
import {
  currentStartPage,
  startPageDraftScope,
  type StartPageState
} from '@/store/slices/ui/start-page-state'
import type { ComposerModalData } from '@/components/new-workspace/composer/composer-modal-data'
import { getRepoExecutionHostId } from '#shared/execution-host/execution-host'
import type { ExecutionHostId } from '#shared/execution-host/execution-host'

const isEmpty = (page: StartPageState): boolean => currentStartPage(page).draft.text === ''

/** Pages with a task written for this host, which has not been sent. */
export function startPagesWrittenFor(hostId: ExecutionHostId): StartPageState[] {
  const { startPages, projectGroups } = useAppStore.getState()
  return startPages.filter((page) => {
    const { draft } = currentStartPage(page)
    const resume: ComposerModalData = draft.resume
    const group = projectGroups.find(({ id }) => id === draft.projectGroupId)
    return (
      !isEmpty(page) &&
      (resume.initialWorkspaceTarget?.hostId === hostId ||
        resume.resumed?.projectlessHostId === hostId ||
        (group !== undefined && getRepoExecutionHostId(group) === hostId))
    )
  })
}

/** Closes the empty pages and these, and opens the one in front anew: work starts somewhere else now. */
export function renewStartPages(written: readonly StartPageState[] = []): void {
  const state = useAppStore.getState()
  const ids = new Set(written.map(({ id }) => id))
  const outdated = state.startPages.filter(
    (page) => ids.has(page.id) || (isEmpty(page) && !page.handingOver)
  )
  for (const page of outdated) {
    deleteNativeChatComposerDraft(startPageDraftScope(page))
    state.closeStartPage(page.id)
  }
  // Behind Settings the page opens again by itself.
  if (outdated.some(({ shown }) => shown) && state.activeView === 'terminal') {
    state.openModal('new-workspace-composer', { telemetrySource: 'unknown' })
  }
}
