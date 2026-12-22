// Orca Team: the part of Codex's config that says which hooks may run.

const HOOK_STATE = /^\[hooks\.state\."([^"\n]+)"\]\n(?:(?!\[).*(?:\n|$))*/gm

/** The person's config with the server's trust in Orca's own hooks, its paths moved to their home. */
export function withCodexHookTrust(
  own: string,
  server: string,
  serverHome: string,
  home: string
): string {
  const hooks = (root: string): string => `${root}/.codex/hooks.json:`
  const trusted = [...server.matchAll(HOOK_STATE)]
    .filter(([, name]) => name.startsWith(hooks(serverHome)))
    .map(([block]) => block.trim().replace(hooks(serverHome), hooks(home)))
  if (trusted.every((block) => own.includes(block))) {
    return own
  }
  const rest = own
    .replace(HOOK_STATE, (block, name: string) => (name.startsWith(hooks(home)) ? '' : block))
    .trim()
  return `${[rest, ...trusted].filter(Boolean).join('\n\n')}\n`
}
