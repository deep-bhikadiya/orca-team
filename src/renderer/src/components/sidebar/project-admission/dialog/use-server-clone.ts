// A clone on a server: it can take hours on a slow line, so it shows its progress and can be cancelled
// instead of giving up after a fixed time.
import { useCallback, useEffect, useState } from 'react'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import type { CloneProgress } from '../../../../../../shared/git/clone/clone-progress'
import {
  CLONE_TARGET_ALREADY_EXISTS_ERROR,
  type CloneTargetArgs
} from '../../../../../../shared/git/clone/clone-target-check'
import { createNonSecureContextUuid } from '../../../../../../shared/identifiers/non-secure-context-uuid'
import type { RuntimeClientTarget } from '../../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { hasRuntimeRpcErrorCode } from '../../../../../../shared/remote-runtime/rpc/runtime-rpc-error-code'
import type { Repo } from '../../../../../../shared/repository/repo-types'

const CONNECT_TIMEOUT_MS = 10 * 60_000
const CLONE_TIMEOUT_MS = 24 * 60 * 60_000
const PROGRESS_INTERVAL_MS = 1_000

/** Whether the server doesn't know the call: an older one, or for the progress any that is not Orca Team. */
const lacksCall = (error: unknown): boolean => hasRuntimeRpcErrorCode(error, 'method_not_found')

type RunningClone = { target: RuntimeClientTarget; operationId: string }

async function runClone(
  { target, operationId }: RunningClone,
  args: CloneTargetArgs,
  onEnded: () => void
): Promise<Repo | null> {
  // Cloning is the user's act: it may wake an idle-stopped WSL host (#46567).
  const options = {
    timeoutMs: CONNECT_TIMEOUT_MS,
    responseTimeoutMs: CLONE_TIMEOUT_MS,
    wake: true
  }
  try {
    const result = await callRuntimeRpc(
      target,
      'repo.cloneCancellable',
      { ...args, operationId },
      options
    )
    return 'repo' in result ? result.repo : null
  } catch (error) {
    // An older server, or an empty folder that is already there: neither can be cancelled.
    const isPlain =
      lacksCall(error) ||
      (error instanceof Error && error.message === CLONE_TARGET_ALREADY_EXISTS_ERROR)
    if (!isPlain) {
      throw error
    }
  } finally {
    onEnded()
  }
  return (await callRuntimeRpc(target, 'repo.clone', args, options)).repo
}

/** `onProgress` must be stable: a new one starts the polling again. */
export function useServerClone(onProgress: (progress: CloneProgress) => void): {
  /** The new project, or null when it was cancelled. */
  cloneOnServer: (target: RuntimeClientTarget, args: CloneTargetArgs) => Promise<Repo | null>
  /** Null while no clone that can be cancelled is running. */
  cancelClone: (() => Promise<void>) | null
  /** Stops following a clone the dialog has left; it goes on on its server. */
  forgetClone: () => void
} {
  const [running, setRunning] = useState<RunningClone | null>(null)

  useEffect(() => {
    if (!running) {
      return
    }
    let timer: ReturnType<typeof setTimeout> | undefined
    let stopped = false
    const ask = async (): Promise<void> => {
      try {
        const { progress } = await callRuntimeRpc(
          running.target,
          'repo.cloneProgress',
          { operationId: running.operationId },
          { timeoutMs: 15_000, background: true }
        )
        if (progress && !stopped) {
          onProgress(progress)
        }
      } catch (error) {
        // An older server: the clone runs, without progress.
        if (lacksCall(error)) {
          return
        }
      }
      if (!stopped) {
        timer = setTimeout(() => void ask(), PROGRESS_INTERVAL_MS)
      }
    }
    timer = setTimeout(() => void ask(), PROGRESS_INTERVAL_MS)
    return () => {
      stopped = true
      clearTimeout(timer)
    }
  }, [running, onProgress])

  const cloneOnServer = useCallback(
    async (target: RuntimeClientTarget, args: CloneTargetArgs): Promise<Repo | null> => {
      const clone = { target, operationId: createNonSecureContextUuid() }
      setRunning(clone)
      return runClone(clone, args, () =>
        setRunning((current) => (current === clone ? null : current))
      )
    },
    []
  )

  const cancelClone = useCallback(async (): Promise<void> => {
    if (running) {
      await callRuntimeRpc(
        running.target,
        'repo.cloneCancel',
        { operationId: running.operationId },
        { timeoutMs: 30_000 }
      )
    }
  }, [running])

  const forgetClone = useCallback(() => setRunning(null), [])

  return { cloneOnServer, cancelClone: running ? cancelClone : null, forgetClone }
}
