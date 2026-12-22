// Orca Team: which provider credential the server's settings file supplies, by name only.
import type { TeamProviderKeys } from '../../../shared/team/team-records'

/** The variables each agent reads, in the order it prefers them. */
const CLAUDE_KEYS = ['ANTHROPIC_API_KEY', 'CLAUDE_CODE_OAUTH_TOKEN'] as const
const CODEX_KEYS = ['CODEX_API_KEY', 'OPENAI_API_KEY'] as const

export function teamProviderKeys(env: NodeJS.ProcessEnv = process.env): TeamProviderKeys {
  const first = (names: readonly string[]): string | null =>
    names.find((name) => env[name]?.trim()) ?? null
  return { claude: first(CLAUDE_KEYS), codex: first(CODEX_KEYS) }
}
