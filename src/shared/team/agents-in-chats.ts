// Orca Team: a team server starts agents in chats only, and says so, so that clients don't offer a terminal.
export const TEAM_AGENTS_IN_CHATS_CAPABILITY = 'team.agents-in-chats.v1' as const

/** False too while a host has not said what it can do yet: the server refuses it either way. */
export const hostRunsAgentsInChatsOnly = (
  capabilities: readonly string[] | null | undefined
): boolean => capabilities?.includes(TEAM_AGENTS_IN_CHATS_CAPABILITY) === true
