import type { AgentJournalMessageItem } from '../agent-session/journal/agent-session-journal-types'

/** One queued card in a message made of several: where its words start in `messageWords`, and its stamp.
 *  `joined` when the card was itself made of several. */
export type JoinedCard = Pick<AgentJournalMessageItem, 'typedBy'> & {
  id: string
  start: number
  joined?: true
}
