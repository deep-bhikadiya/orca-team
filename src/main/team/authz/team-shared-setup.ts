// Orca Team: remote hosts, the server's own accounts and what MCP servers do for the whole server are set up
// once for everyone. Orca lets every paired device change them; here members use what is there, and the owner
// and admins change it. What members may do with single MCP servers is settled in team-mcp-servers.ts.
import { isAdminsBotCall } from '../bots/team-bot-call-rules'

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
  'ssh.removeTarget',
  // Who the server is to Orca's cloud. Its state stays readable: the app looks at it on its own.
  'orcaAccount.selectOrg',
  'orcaAccount.signOut',
  // These delete workspaces and chats of every project.
  'workspaceCleanup.runNow',
  'workspaceCleanup.deleteOldOrcaChats',
  // Which other servers' agents may write to the agents here.
  'pairedServerAsks.decide',
  'pairedServerAsks.setServerAccess',
  // About the other servers this one is connected to, which are its owner's.
  'runtimeEnvironment.reconnectWslHost',
  'runtimeEnvironment.unsavedFiles',
  // Stops the terminal service everyone's held terminals run in, then starts those.
  'layout.reopenHeldPanes',
  'layout.startWslHeldPanes'
])

/** Whole groups, so that a new call in one is an admin's until someone decides otherwise. */
const SHARED_GROUPS = [
  /^orcaAccount\.signIn\./,
  // The mail, calendar and files of the Google accounts on this server. Bots use them on the server itself.
  /^google\.(?!status$)/,
  // Everything the owner's own sidebar shows; members' windows build theirs from their own lists.
  /^sidebarInputs\.(?!repoIcons$|reportView$)/,
  // Only for `orca` on the server: it hands out control of the terminal it names.
  /^agentTeams\./,
  // Speaks as one of the server's agents, to its owner and in the chat apps it is in: only for `orca` here.
  /^connector\.(?!slackMirror\.)/,
  // The owner's other computers, for the owner's phone. A member's phone asks for the lists on its own: they are empty.
  /^mobileRelay\.(?!hosts\.list$|projectSections$)/
]

export function changesSharedSetup(methodName: string): boolean {
  return (
    SHARED_SETUP.has(methodName) ||
    isAdminsBotCall(methodName) ||
    SHARED_GROUPS.some((group) => group.test(methodName))
  )
}
