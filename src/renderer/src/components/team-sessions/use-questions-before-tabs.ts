// Orca Team: a chat that was closed gets its tab back because its agent asks something. The question is told
// before that tab is there to notify anyone, so it is told once more as soon as it is.
import { useEffect, useRef } from 'react'
import { getStructuredAgentSessionTurnCompletionFeed } from '@/runtime/native-chat/status/structured-agent-session-turn-completion-feed'
import type { RuntimeClientTarget } from '../../../../shared/remote-runtime/host-catalog/runtime-client-target'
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
    questions.current.forEach(({ at, tellAgain }, sessionId) => {
      const isLate = Date.now() - at > TAB_COMES_WITHIN_MS
      if (isLate || shown.current.has(sessionId)) {
        questions.current.delete(sessionId)
      }
      if (!isLate && shown.current.has(sessionId)) {
        tellAgain()
      }
    })
  }, [tabs])

  useEffect(() => {
    const stops = hosts.map(({ target }) =>
      listenForQuestions(target, (sessionId, tellAgain) => {
        if (!shown.current.has(sessionId)) {
          questions.current.set(sessionId, { at: Date.now(), tellAgain })
        }
      })
    )
    return () => stops.forEach((stop) => stop())
  }, [hosts])
}

function listenForQuestions(
  target: RuntimeClientTarget,
  asked: (sessionId: string, tellAgain: () => void) => void
): () => void {
  const feed = getStructuredAgentSessionTurnCompletionFeed(target)
  const deactivate = feed.activate()
  const stop = feed.subscribe((edge) => {
    if (edge.type === 'prompt') {
      asked(edge.prompt.sessionId, () => feed.tellAgain(edge))
    }
  })
  return () => {
    stop()
    deactivate()
  }
}
