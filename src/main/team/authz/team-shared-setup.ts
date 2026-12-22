// Orca Team: tool servers and remote hosts are set up once for everyone on the server. Orca lets every
// paired device change them; here members use what is there, and the owner and admins change it.
const SHARED_SETUP: ReadonlySet<string> = new Set([
  'mcpServers.add',
  'mcpServers.update',
  'mcpServers.remove',
  'mcpServers.setAgentEnabled',
  'mcpServers.setWorkspaces',
  'mcpServers.setSharedProcess',
  'mcpServers.move',
  'mcpServers.copy',
  'mcpServers.agentFiles.allow',
  // Hands out the server's own sign-in to its tools; agents get it on the server itself.
  'mcpServers.connect',
  // Counts, and restarts, everyone's sessions.
  'mcpServers.sessions.stale',
  'mcpServers.sessions.restart',
  'mcpServers.signIn.start',
  'mcpServers.signIn.finish',
  'mcpServers.signIn.cancel',
  'mcpServers.signOut',
  'ssh.addTarget',
  'ssh.updateTarget',
  'ssh.removeTarget'
])

export function changesSharedSetup(methodName: string): boolean {
  return SHARED_SETUP.has(methodName)
}
