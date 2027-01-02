import type { AgentSessionRecord } from '#shared/agent-session/lifecycle/agent-session-record'
import { hasMovedWithBot } from '../../../team/accounts/bot-homes-place'

/** First pin wins: resolving workspace settings again must not silently move an existing conversation. */
export function pinAgentSessionRecordLaunchDirectory(
  record: AgentSessionRecord,
  launchDirectory: string,
  now: number
): AgentSessionRecord {
  const pinned = record.launchDirectory
  if (pinned !== undefined && !hasMovedWithBot(pinned, launchDirectory)) {
    return record
  }
  return { ...record, launchDirectory, updatedAt: now }
}
