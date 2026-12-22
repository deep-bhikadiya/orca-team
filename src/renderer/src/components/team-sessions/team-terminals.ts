// Orca Team: who started each terminal, asked once per terminal and kept here for tabs and panes. Any other
// Orca server refuses the question, so nothing changes there.
import { useCallback, useMemo, useSyncExternalStore } from 'react'
import { useAppStoreEntry } from '@/store/use-app-store-keys'
import { subscribeRuntimeHostContactRegained } from '@/runtime/hosts/connections/runtime-host-contact-regained'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { parseRemoteRuntimePtyId } from '../../../../shared/remote-runtime/remote-runtime-pty-id'
import type { TeamTerminal } from '../../../../shared/team/team-records'

/** `canShare`: the person using Orca may give others access to it. */
export type TeamSession = TeamTerminal & { environmentId: string; canShare: boolean }

const BATCH_MS = 50
const MAX_PER_CALL = 500

let known: ReadonlyMap<string, TeamSession> = new Map()
const asked = new Set<string>()
const waiting = new Map<string, Set<string>>()
const watched = new Set<string>()
const listeners = new Set<() => void>()

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

async function ask(environmentId: string, ptyIds: readonly string[]): Promise<void> {
  const byHandle = new Map(
    ptyIds.map((ptyId) => [parseRemoteRuntimePtyId(ptyId)?.handle ?? '', ptyId])
  )
  const answer = await callRuntimeRpc<{ terminals: TeamTerminal[]; canShare: boolean }>(
    { kind: 'environment', environmentId },
    'team.terminals.describe',
    { terminals: [...byHandle.keys()].slice(0, MAX_PER_CALL) },
    { timeoutMs: 20_000, background: true }
  ).catch(() => null)
  const next = new Map(known)
  for (const terminal of answer?.terminals ?? []) {
    const ptyId = byHandle.get(terminal.terminal)
    if (ptyId) {
      next.set(ptyId, { ...terminal, environmentId, canShare: answer?.canShare === true })
    }
  }
  known = next
  listeners.forEach((listener) => listener())
}

function request(ptyId: string): void {
  const environmentId = parseRemoteRuntimePtyId(ptyId)?.environmentId
  if (!environmentId || asked.has(ptyId)) {
    return
  }
  asked.add(ptyId)
  if (!watched.has(environmentId)) {
    watched.add(environmentId)
    // The server drops a member's connection when their access changes, so contact again means ask again.
    subscribeRuntimeHostContactRegained(environmentId, () => {
      const again = [...asked].filter(
        (id) => parseRemoteRuntimePtyId(id)?.environmentId === environmentId
      )
      void ask(environmentId, again)
    })
  }
  const batch = waiting.get(environmentId)
  if (batch) {
    batch.add(ptyId)
    return
  }
  waiting.set(environmentId, new Set([ptyId]))
  setTimeout(() => {
    const ptyIds = [...(waiting.get(environmentId) ?? [])]
    waiting.delete(environmentId)
    void ask(environmentId, ptyIds)
  }, BATCH_MS)
}

export function useTeamSession(ptyId: string | null | undefined): TeamSession | undefined {
  return useSyncExternalStore(
    useCallback(
      (listener) => {
        if (ptyId) {
          request(ptyId)
        }
        return subscribe(listener)
      },
      [ptyId]
    ),
    () => (ptyId ? known.get(ptyId) : undefined)
  )
}

const NONE: readonly TeamSession[] = []

/** The sessions in a tab's panes, once the team server has answered. */
export function useTeamTabSessions(tabId: string): readonly TeamSession[] {
  const ptyIds = useAppStoreEntry('ptyIdsByTabId', tabId)
  const key = ptyIds?.join('\n') ?? ''
  const sessions = useSyncExternalStore(
    useCallback(
      (listener) => {
        key.split('\n').filter(Boolean).forEach(request)
        return subscribe(listener)
      },
      [key]
    ),
    () => known
  )
  return useMemo(() => {
    const found = key.split('\n').flatMap((id) => sessions.get(id) ?? [])
    return found.length > 0 ? found : NONE
  }, [key, sessions])
}

/** False when closing the tab would stop another person's session, which the server refuses. */
export function useTeamTabClosable(tabId: string): boolean {
  return !useTeamTabSessions(tabId).some(
    (session) => session.owner && (session.access === 'view' || session.access === 'none')
  )
}
