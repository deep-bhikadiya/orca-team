// Orca Team: which queued cards a message sent as one was made of. Runs in the journal's own thread.
import type Database from '../../sqlite/sync-database'
import type { AgentJournalMessageItem } from '../../../shared/agent-session/journal/agent-session-journal-types'
import { messageWords } from '../../../shared/agent-session/lifecycle/stopping/agent-session-stopped-history'
import type { JoinedCard } from '../../../shared/team/joined-queue-cards'
import { QUEUE_CARD_CONSUMED_AS_SQL } from '../../native-chat/agent-session-journal/database/journal-submission-window-indexes'
import { combinedQueueBody } from '../../native-chat/agent-session-journal/queued-messages/journal-domain-queue-batch-body'
import { journalDomainQueueRow } from '../../native-chat/agent-session-journal/journal-domain-queue-rows'
import { readJournalDomainSubmissionAttempt } from '../../native-chat/agent-session-journal/submissions/journal-domain-submission-records'

type Target = { sessionId: string; epoch: string }

/** The cards a message was made of, by the journal's own record and never by its words, which anyone can
 *  type. Undefined for a message that was not joined; empty when its cards no longer add up to it. */
export function joinedCards(
  db: Database.Database,
  target: Target,
  messageId: string,
  body: AgentJournalMessageItem
): JoinedCard[] | undefined {
  const sources = sourcesOf(db, target, messageId)
  if (!sources) {
    return undefined
  }
  const words = messageWords(body)
  const parts = sources.flatMap((id) => journalDomainQueueRow(db, target, id)?.card ?? [])
  // Someone may have edited it since, while it waited as one card.
  if (parts.length !== sources.length || messageWords(combinedQueueBody(parts)) !== words) {
    return []
  }
  return parts.map(({ messageId: id, body: { typedBy } }, index) => {
    const from = index ? messageWords(combinedQueueBody(parts.slice(0, index))).length : 0
    return {
      id,
      start: words.indexOf(`Queued ${index + 1}`, from),
      ...(typedBy ? { typedBy } : {}),
      ...(sourcesOf(db, target, id) ? { joined: true as const } : {})
    }
  })
}

/** Follows a send back through the cards it waited as, to the one that was joined. */
function sourcesOf(
  db: Database.Database,
  target: Target,
  messageId: string
): readonly string[] | undefined {
  const seen = new Set<string>()
  let id: string | null | undefined = messageId
  while (id && !seen.has(id)) {
    seen.add(id)
    const attempt: ReturnType<typeof readJournalDomainSubmissionAttempt> =
      readJournalDomainSubmissionAttempt(db, target, id, false)
    const admission = attempt?.admission
    const sources = admission?.batchMessageIds ?? splitSources(db, target, id)
    if (sources) {
      return sources
    }
    id = admission?.familyId ?? journalDomainQueueRow(db, target, id)?.card.recovers
  }
  return undefined
}

/** "Send all" joins the cards for another agent into one that waits its turn. */
function splitSources(db: Database.Database, target: Target, cardId: string): string[] | undefined {
  if (!cardId.includes(':split:')) {
    return undefined
  }
  const rows = db
    .prepare(`SELECT message_id FROM journal_queue_cards WHERE session_id=? AND epoch=?
      AND state='withdrawn' AND ${QUEUE_CARD_CONSUMED_AS_SQL}=? ORDER BY position`)
    .all(target.sessionId, target.epoch, cardId)
  return rows.length > 0 ? rows.map((row) => String(row.message_id)) : undefined
}
