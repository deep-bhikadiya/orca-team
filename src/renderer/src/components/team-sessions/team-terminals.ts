// Orca Team: who started each terminal and chat, asked once and kept here for tabs and panes. Any other
// Orca server refuses the question, so nothing changes there.
import { useCallback, useMemo, useSyncExternalStore } from 'react'
import { workspaceOwnerKeys } from '@/lib/workspace/ownership/worktree-runtime-owner-state'
import { useAppStoreEntry, useAppStoreFields } from '@/store/use-app-store-keys'
import {
  structuredAgentSessionOwnerForTab,
  structuredAgentSessionTargetForHost
} from '@/runtime/native-chat/session-ownership/structured-agent-session-owner'
import { subscribeRuntimeHostContactRegained } from '@/runtime/hosts/connections/runtime-host-contact-regained'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import type { RuntimeClientTarget } from '../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import {
  parseRemoteRuntimePtyId,
  toRemoteRuntimePtyId
} from '../../../../shared/remote-runtime/remote-runtime-pty-id'
import type { TeamTerminal } from '../../../../shared/team/team-records'

/** `canShare`: the person using Orca may give others access to it. */
export type TeamSession = TeamTerminal & { environmentId: string; canShare: boolean }

const BATCH_MS = 50
const MAX_PER_CALL = 500
/** A tab can show before the server has noted who started it. */
const ASK_AGAIN_MS = 3000

let known: ReadonlyMap<string, TeamSession> = new Map()
const asked = new Set<string>()
const askedAgain = new Set<string>()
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
  const unnamed = ptyIds.filter(
    (ptyId) => next.get(ptyId)?.owner === null && !askedAgain.has(ptyId)
  )
  if (unnamed.length > 0) {
    unnamed.forEach((ptyId) => askedAgain.add(ptyId))
    setTimeout(() => void ask(environmentId, unnamed), ASK_AGAIN_MS)
  }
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

/** A chat goes by its own id where a terminal goes by its handle. */
function chatKey(target: RuntimeClientTarget | null, sessionId: string): string | null {
  return target?.kind === 'environment'
    ? toRemoteRuntimePtyId(sessionId, target.environmentId)
    : null
}

function useTeamChat(target: RuntimeClientTarget, sessionId: string): TeamSession | undefined {
  return useTeamSession(chatKey(target, sessionId))
}

/** What the person using Orca may do in a chat. `prompts`: whether they see the agent's questions here. */
export type TeamChatReader =
  | { canWrite: true; prompts: 'shown' }
  | { canWrite: false; prompts: 'unshown'; ownerName: string }

const WRITER: TeamChatReader = { canWrite: true, prompts: 'shown' }

export function useTeamChatReader(target: RuntimeClientTarget, sessionId: string): TeamChatReader {
  const chat = useTeamChat(target, sessionId)
  return chat?.owner && (chat.access === 'none' || chat.access === 'view')
    ? { canWrite: false, prompts: 'unshown', ownerName: chat.owner.displayName }
    : WRITER
}

/** The chat a tab shows, on whichever server has it; undefined for a terminal's tab. */
export function useTeamTabChat(tabId: string, worktreeId: string): TeamSession | undefined {
  const tab = useAppStoreEntry('unifiedTabsByWorktree', worktreeId, (tabs) =>
    tabs?.find(({ id, contentType }) => id === tabId && contentType === 'agent-session')
  )
  const host = useAppStoreFields(workspaceOwnerKeys, (state) =>
    tab ? structuredAgentSessionOwnerForTab(state, tab) : null
  )
  return useTeamSession(
    tab ? chatKey(structuredAgentSessionTargetForHost(host), tab.entityId) : null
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
