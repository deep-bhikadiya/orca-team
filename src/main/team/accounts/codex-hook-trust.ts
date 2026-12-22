// Orca Team: the part of Codex's config that says which hooks may run.

const HOOK_STATE = /^\[hooks\.state\."([^"\n]+)"\]\n(?:(?!\[).*(?:\n|$))*/gm

/** The person's config with the server's trust in Orca's own hooks, its paths moved to their homes. */
export function withCodexHookTrust(
  own: string,
  server: string,
  serverHome: string,
  /** Every folder the person's Codex may have as its home. */
  homes: readonly string[]
): string {
  const hooks = (codexHome: string): string => `${codexHome}/hooks.json:`
  const theirs = hooks(`${serverHome}/.codex`)
  const trusted = [...server.matchAll(HOOK_STATE)]
    .filter(([, name]) => name.startsWith(theirs))
    .flatMap(([block]) => homes.map((home) => block.trim().replace(theirs, hooks(home))))
  if (trusted.every((block) => own.includes(block))) {
    return own
  }
  const rest = own
    .replace(HOOK_STATE, (block, name: string) =>
      homes.some((home) => name.startsWith(hooks(home))) ? '' : block
    )
    .trim()
  return `${[rest, ...trusted].filter(Boolean).join('\n\n')}\n`
}
