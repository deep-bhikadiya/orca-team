// Orca Team: the conversation file an agent's status report names. The report comes from the person's own
// programs and could name any file, so the server reads only its own name for that person's conversation.
import { join, normalize } from 'node:path'
import { parseHookBodyPayloadRecord } from '../../../shared/agent-hook-listener/grok-result-discovery'
import { SERVER_HOME, personHome } from './account-launch'
import { TRANSCRIPT_FOLDERS, transcriptOwner } from './transcript-mirror'

const NAMES_TRANSCRIPT = /transcript_?path$/i

let accountsOfPane: ((paneKey: string) => number[]) | null = null

/** The person's account first, then others whose files count as theirs. */
export function setHookPaneAccounts(next: ((paneKey: string) => number[]) | null): void {
  accountsOfPane = next
}

export function withPersonTranscripts(body: unknown): unknown {
  const payload = accountsOfPane && parseHookBodyPayloadRecord(body)
  if (!accountsOfPane || !payload || typeof body !== 'object' || body === null) {
    return body
  }
  const paneKey = 'paneKey' in body ? body.paneKey : undefined
  const accounts = typeof paneKey === 'string' ? accountsOfPane(paneKey.trim()) : []
  const own: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(payload)) {
    const path =
      typeof value === 'string' && NAMES_TRANSCRIPT.test(key)
        ? serverNameOf(value, accounts)
        : value
    if (path !== undefined) {
      own[key] = path
    }
  }
  // A report can also name the folder where Grok keeps its conversations. The server can't open a person's,
  // so it looks in none.
  return { ...body, payload: own, grokHome: '/dev/null' }
}

export function serverNameOf(
  path: string,
  accounts: readonly number[],
  ownerOf: (path: string) => number | undefined = transcriptOwner
): string | undefined {
  const [uid] = accounts
  if (uid === undefined || !path.endsWith('.jsonl')) {
    return undefined
  }
  // With an account added in Orca, Codex reaches the same conversations through that account's folder.
  const real = normalize(path).replace(
    /\/\.codex-accounts\/[\w-]+\/sessions\//,
    '/.codex/sessions/'
  )
  for (const folder of TRANSCRIPT_FOLDERS) {
    for (const home of [personHome(uid), SERVER_HOME]) {
      if (real.startsWith(`${home}/${folder}/`)) {
        const own = join(SERVER_HOME, real.slice(home.length))
        // Not known yet: a conversation that is only starting.
        const owner = ownerOf(own)
        return owner === undefined || accounts.includes(owner) ? own : undefined
      }
    }
  }
  return undefined
}
