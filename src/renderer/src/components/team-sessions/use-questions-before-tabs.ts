// Orca Team: a chat that was closed gets its tab back because its agent asks something. The question is told
// before that tab is there to notify anyone, so it is told once more as soon as it is.
import { useEffect, useRef } from 'react'
import { getStructuredAgentSessionTurnCompletionFeed } from '@/runtime/native-chat/status/structured-agent-session-turn-completion-feed'
import type { AgentSessionAttentionEdge } from '../../../../shared/agent-session/view/agent-session-attention'
import type { Tab } from '../../../../shared/workspace-layout/tab-groups/tab-types'
import { useTeamHosts } from '../settings/team/use-team-host'

/** A tab that comes later was opened by a person, who sees the question in it. */
const TAB_COMES_WITHIN_MS = 30_000

type Question = { at: number; tellAgain: () => void }

export function useQuestionsBeforeTabs(tabs: readonly Pick<Tab, 'entityId'>[]): void {
  const hosts = useTeamHosts(true)
  const shown = useRef<ReadonlySet<string>>(new Set())
  const questions = useRef(new Map<string, Question>())

  // Runs after the tabs' own components began to listen.
  useEffect(() => {
    shown.current = new Set(tabs.map(({ entityId }) => entityId))
    for (const [sessionId, { at, tellAgain }] of questions.current) {
      const isLate = Date.now() - at > TAB_COMES_WITHIN_MS
      if (isLate || shown.current.has(sessionId)) {
        questions.current.delete(sessionId)
      }
      if (!isLate && shown.current.has(sessionId)) {
        tellAgain()
      }
    }
  }, [tabs])

  useEffect(() => {
    const stops = hosts.flatMap(({ target }) => {
      const feed = getStructuredAgentSessionTurnCompletionFeed(target)
      const listen = (edge: AgentSessionAttentionEdge): void => {
        if (edge.type === 'prompt' && !shown.current.has(edge.prompt.sessionId)) {
          questions.current.set(edge.prompt.sessionId, {
            at: Date.now(),
            tellAgain: () => feed.tellAgain(edge)
          })
        }
      }
      return [feed.activate(), feed.subscribe(listen)]
    })
    return () => stops.forEach((stop) => stop())
  }, [hosts])
}
