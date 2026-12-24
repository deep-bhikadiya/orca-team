// Orca Team: remote hosts, and what MCP servers do for the whole server, are set up once for everyone. Orca
// lets every paired device change them; here members use what is there, and the owner and admins change it.
// What members may do with single MCP servers is settled in team-mcp-servers.ts.
const SHARED_SETUP: ReadonlySet<string> = new Set([
  'mcpServers.setSharedProcess',
  'mcpServers.move',
  'mcpServers.copy',
  'mcpServers.agentFiles.allow',
  // Hands out the server's own sign-in to its tools; agents get it on the server itself.
  'mcpServers.connect',
  // Counts, and restarts, everyone's sessions.
  'mcpServers.sessions.stale',
  'mcpServers.sessions.restart',
  'ssh.addTarget',
  'ssh.updateTarget',
  'ssh.removeTarget'
])

export function changesSharedSetup(methodName: string): boolean {
  return SHARED_SETUP.has(methodName)
}
