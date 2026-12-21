import { readFileSync, statSync } from 'node:fs'

/** File with server-level provider credentials (KEY=VALUE lines), owned by the service user, mode 600. */
export const TEAM_PROVIDER_ENV_FILE_ENV = 'ORCA_TEAM_PROVIDER_ENV_FILE'

/** Only provider credentials and endpoints; anything else in the file is ignored. */
export const TEAM_PROVIDER_ENV_KEYS = new Set([
  'ANTHROPIC_API_KEY',
  'ANTHROPIC_BASE_URL',
  'CLAUDE_CODE_OAUTH_TOKEN',
  'OPENAI_API_KEY',
  'OPENAI_BASE_URL',
  'CODEX_API_KEY'
])

export type ProviderEnvLoad =
  | { ok: true; loaded: string[]; skipped: string[] }
  | { ok: false; reason: string }

export function parseProviderEnvFile(text: string): Map<string, string> {
  const values = new Map<string, string>()
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line || line.startsWith('#')) {
      continue
    }
    const match = /^(?:export\s+)?([A-Z_][A-Z0-9_]*)\s*=\s*(.*)$/.exec(line)
    if (!match) {
      continue
    }
    let value = match[2]
    if (value.length >= 2 && (value[0] === '"' || value[0] === "'") && value.endsWith(value[0])) {
      value = value.slice(1, -1)
    }
    if (value) {
      values.set(match[1], value)
    }
  }
  return values
}

/** Copies allowlisted provider credentials into `env` without overriding values already set there. */
export function loadTeamProviderEnv(
  env: NodeJS.ProcessEnv,
  io: {
    stat: (path: string) => { mode: number; uid: number }
    read: (path: string) => string
    uid: number
  } = {
    stat: (path) => statSync(path),
    read: (path) => readFileSync(path, 'utf8'),
    uid: process.getuid?.() ?? -1
  }
): ProviderEnvLoad {
  const path = env[TEAM_PROVIDER_ENV_FILE_ENV]?.trim()
  if (!path) {
    return { ok: true, loaded: [], skipped: [] }
  }
  let stat: { mode: number; uid: number }
  let text: string
  try {
    stat = io.stat(path)
    text = io.read(path)
  } catch (error) {
    return {
      ok: false,
      reason: `Cannot read ${TEAM_PROVIDER_ENV_FILE_ENV} (${path}): ${String(error)}`
    }
  }
  if ((stat.mode & 0o077) !== 0) {
    return {
      ok: false,
      reason: `${path} must not be readable by other users; run chmod 600 on it.`
    }
  }
  if (io.uid >= 0 && stat.uid !== io.uid) {
    return { ok: false, reason: `${path} must be owned by the account running orca serve.` }
  }
  const loaded: string[] = []
  const skipped: string[] = []
  for (const [key, value] of parseProviderEnvFile(text)) {
    if (!TEAM_PROVIDER_ENV_KEYS.has(key) || env[key]) {
      skipped.push(key)
      continue
    }
    env[key] = value
    loaded.push(key)
  }
  return { ok: true, loaded, skipped }
}
