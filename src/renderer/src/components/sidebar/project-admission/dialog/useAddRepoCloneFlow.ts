import type { CloneProgress } from '../../../../../../shared/git/clone/clone-progress'
import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import { toast } from 'sonner'
import {
  typedPathForHost,
  typedPathForHostOrRefuse
} from '@/runtime/hosts/wsl/typed-wsl-host-path-refusal'
import type { CloneTargetArgs } from '#shared/git/clone/clone-target-check'
import type { Repo } from '#shared/repository/repo-types'
import type { AddRepoExistingWorkspaceSource } from '../../../../../../shared/telemetry/schemas/telemetry-property-schemas'
import { useTeamProjectPlaces } from '@/runtime/team/team-project-places'
import { getCloneDestinationAutoFill } from '../create/clone-defaults'
import { rememberCloneParentFolder } from '../create/clone-parent-memory'
import { useServerClone } from './use-server-clone'
import type { AddRepoDialogStep } from './add-repo-dialog-types'
import { translate } from '@/i18n/i18n'
import { extractIpcErrorMessage } from '@/runtime/errors/ipc-error'
import { upsertAddedRepoWithProjectHostSetup } from '../completion/add-repo-store-upsert'
import {
  resolveAddRepoRuntimeTarget,
  worktreeRefreshOptions
} from '../host-selection/add-repo-runtime-owner'
import {
  toRuntimeExecutionHostId,
  type ExecutionHostId
} from '../../../../../../shared/execution-host/execution-host'
import {
  useCloneFolderOverride,
  type CloneFolderOverride
} from '../clone-folder/use-clone-folder-override'

export function useAddRepoCloneFlow({
  step,
  hostId,
  activeRuntimeEnvironmentId,
  workspaceDir,
  fetchWorktrees,
  onGitRepoReady
}: {
  step: AddRepoDialogStep
  /** The dialog's chosen host; null while it is unresolved, which blocks the clone. */
  hostId?: string | null
  activeRuntimeEnvironmentId: string | null | undefined
  workspaceDir: string | null | undefined
  fetchWorktrees: (
    repoId: string,
    options?: {
      requireAuthoritative?: boolean
      executionHostId?: ExecutionHostId
    }
  ) => Promise<unknown>
  onGitRepoReady: (
    repoId: string,
    source: AddRepoExistingWorkspaceSource,
    executionHostId?: ExecutionHostId
  ) => Promise<void>
}): {
  cloneUrl: string
  cloneDestination: string
  cloneError: string | null
  cloneFolder: CloneFolderOverride | null
  cloneProgress: CloneProgress | null
  onCancelClone: (() => Promise<void>) | null
  isCloning: boolean
  changeCloneUrl: (url: string) => void
  changeCloneDestination: (destination: string) => void
  changeCloneFolderName: (name: string) => void
  setCloneError: Dispatch<SetStateAction<string | null>>
  resetCloneFlow: () => void
  abortLocalClone: () => void
  handlePickDestination: () => Promise<void>
  handleClone: () => Promise<void>
} {
  const [cloneUrl, setCloneUrl] = useState('')
  const [cloneDestination, setCloneDestination] = useState('')
  const [isCloning, setIsCloning] = useState(false)
  const [cloneError, setCloneError] = useState<string | null>(null)
  const ownerHostId = activeRuntimeEnvironmentId?.trim()
    ? toRuntimeExecutionHostId(activeRuntimeEnvironmentId)
    : null
  const { cloneFolder, cloneArgs, setCloneFolderName, resetCloneFolder, checkCloneFolderTaken } =
    useCloneFolderOverride(cloneUrl, typedPathForHost(cloneDestination.trim(), ownerHostId))
  const [cloneProgress, setCloneProgress] = useState<CloneProgress | null>(null)
  const { cloneOnServer, cancelClone, forgetClone } = useServerClone(setCloneProgress)
  const hostToken = activeRuntimeEnvironmentId?.trim() ?? ''
  const hostTokenRef = useRef(hostToken)
  hostTokenRef.current = hostToken
  // Reject stale callbacks after a clone flow is reset or superseded.
  const cloneGenRef = useRef(0)
  const localClonesRunningRef = useRef(0)
  // Allow late settings hydration to fill the default once per clone-step entry.
  const [cloneStepAutoFilled, setCloneStepAutoFilled] = useState(false)

  useEffect(() => {
    if (!isCloning) {
      return
    }
    return window.api.repos.onCloneProgress(setCloneProgress)
  }, [isCloning])

  const teamPlaces = useTeamProjectPlaces(activeRuntimeEnvironmentId)
  const cloneDestinationAutoFill = getCloneDestinationAutoFill({
    step,
    cloneDestination,
    activeRuntimeEnvironmentId,
    workspaceDir,
    cloneStepAutoFilled,
    teamPlaces
  })
  if (step !== 'clone') {
    if (cloneStepAutoFilled) {
      setCloneStepAutoFilled(false)
    }
  } else if (cloneDestinationAutoFill) {
    // Late defaults may seed local destinations; remote clone paths remain user-entered.
    setCloneStepAutoFilled(true)
    setCloneDestination(cloneDestinationAutoFill.destination)
  }

  const resetCloneFlow = useCallback((): void => {
    cloneGenRef.current++
    setCloneUrl('')
    setCloneDestination('')
    setIsCloning(false)
    setCloneError(null)
    resetCloneFolder()
    setCloneProgress(null)
    forgetClone()
  }, [resetCloneFolder, forgetClone])

  const abortLocalClone = useCallback((): void => {
    // cloneAbort stops every desktop clone, including those started outside this dialog.
    if (localClonesRunningRef.current > 0) {
      void window.api.repos.cloneAbort()
    }
  }, [])

  // Each edit clears the last clone failure, which no longer describes these inputs.
  const changeCloneUrl = useCallback((url: string): void => {
    setCloneUrl(url)
    setCloneError(null)
  }, [])
  const changeCloneDestination = useCallback((destination: string): void => {
    setCloneDestination(destination)
    setCloneError(null)
  }, [])
  const changeCloneFolderName = useCallback(
    (name: string): void => {
      setCloneFolderName(name)
      setCloneError(null)
    },
    [setCloneFolderName]
  )

  const handlePickDestination = useCallback(async (): Promise<void> => {
    if (activeRuntimeEnvironmentId?.trim()) {
      // Native folder pickers return client-local paths; remote clone destinations must name paths on their host.
      toast.error(
        translate(
          'auto.components.sidebar.useAddRepoCloneFlow.0dc4d1b657',
          'Enter a host path for the clone destination.'
        )
      )
      return
    }
    const gen = cloneGenRef.current
    const dir = await window.api.repos.pickDirectory()
    if (dir && gen === cloneGenRef.current) {
      setCloneDestination(dir)
      rememberCloneParentFolder(dir)
      setCloneError(null)
    }
  }, [activeRuntimeEnvironmentId])

  const cloneLocally = useCallback((args: CloneTargetArgs): Promise<Repo> => {
    localClonesRunningRef.current++
    return window.api.repos.clone(args).finally(() => {
      localClonesRunningRef.current--
    })
  }, [])

  const handleClone = useCallback(async (): Promise<void> => {
    // Why: without a resolved host the clone below would land on this computer.
    if (!cloneArgs.url || !cloneArgs.destination || hostId === null) {
      return
    }
    if (typedPathForHostOrRefuse(cloneArgs.destination, ownerHostId) === null) {
      return
    }
    const requestHostToken = hostTokenRef.current
    const gen = ++cloneGenRef.current
    const isCurrent = (): boolean =>
      gen === cloneGenRef.current && requestHostToken === hostTokenRef.current
    setIsCloning(true)
    setCloneError(null)
    setCloneProgress(null)
    try {
      const target = resolveAddRepoRuntimeTarget(activeRuntimeEnvironmentId)
      if (await checkCloneFolderTaken(target, isCurrent)) {
        return
      }
      const repo =
        target.kind === 'environment'
          ? await cloneOnServer(target, cloneArgs)
          : await cloneLocally(cloneArgs)
      if (!repo || !isCurrent()) {
        return
      }
      const { repo: ownedRepo } = upsertAddedRepoWithProjectHostSetup(repo, {
        runtimeEnvironmentId: activeRuntimeEnvironmentId
      })
      toast.success(
        translate('auto.components.sidebar.useAddRepoCloneFlow.4d0013cc93', 'Repository cloned'),
        { description: ownedRepo.displayName }
      )
      // A persisted repo should still reveal after a transient non-authoritative refresh.
      const ownerOptions = worktreeRefreshOptions(activeRuntimeEnvironmentId)
      await fetchWorktrees(ownedRepo.id, ownerOptions)
      if (!isCurrent()) {
        return
      }
      await onGitRepoReady(ownedRepo.id, 'clone_url', ownerOptions.executionHostId)
    } catch (err) {
      if (!isCurrent()) {
        return
      }
      const message = extractIpcErrorMessage(err, String(err))
      setCloneError(message)
    } finally {
      if (isCurrent()) {
        setIsCloning(false)
      }
    }
  }, [
    activeRuntimeEnvironmentId,
    checkCloneFolderTaken,
    cloneArgs,
    cloneLocally,
    cloneOnServer,
    fetchWorktrees,
    hostId,
    ownerHostId,
    onGitRepoReady
  ])

  return {
    cloneUrl,
    cloneDestination,
    cloneError,
    cloneFolder,
    cloneProgress,
    onCancelClone: isCloning ? cancelClone : null,
    isCloning,
    changeCloneUrl,
    changeCloneDestination,
    changeCloneFolderName,
    setCloneError,
    resetCloneFlow,
    abortLocalClone,
    handlePickDestination,
    handleClone
  }
}
