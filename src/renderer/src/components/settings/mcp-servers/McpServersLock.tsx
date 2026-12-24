// Orca Team: a team server's MCP servers are shared. A member uses what their projects get, and changes
// only what no other project uses.
import React, { createContext, useContext, type ReactNode } from 'react'
import { TeamAdminsOnlyNote, TeamLocked } from '@/components/settings/team/TeamAdminOnly'
import { useTeamAdminsOnly } from '@/runtime/team/team-admins-only'
import type { McpServerView } from '@/runtime/mcp-servers/mcp-servers-client'
import { useTranslate } from '@/i18n/use-translate'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'

const Locked = createContext(false)

/** Whether this person may not change the server; without one, whether they may not change the whole list. */
export const useMcpServersLocked = (server?: McpServerView): boolean =>
  useContext(Locked) && server?.memberMayChange !== true

export function McpServersLock({
  target,
  children
}: {
  target: RuntimeClientTarget
  children: ReactNode
}): React.JSX.Element {
  const locked = useTeamAdminsOnly({ target, onServer: true })
  return <Locked.Provider value={locked}>{children}</Locked.Provider>
}

/** Says what a member may do: with the list, or with one server on its page. */
export function McpServersLockNote({
  server
}: {
  server?: McpServerView
}): React.JSX.Element | null {
  const t = useTranslate()
  if (!useMcpServersLocked(server)) {
    return null
  }
  return (
    <TeamAdminsOnlyNote>
      {server
        ? t('components.settings.team.adminsOnly', 'Only team admins can change this.')
        : t(
            'settings.mcpServers.team.membersNote',
            'To add an MCP server, open the settings of a project you have. Only team admins can add one for every project.'
          )}
    </TeamAdminsOnlyNote>
  )
}

export function McpServerControls({
  server,
  children
}: {
  server: McpServerView
  children: ReactNode
}): React.JSX.Element {
  return useMcpServersLocked(server) ? (
    <TeamLocked locked>
      {/* The page's own spacing: its groups are inside the fieldset now. */}
      <div className="flex flex-col gap-10">{children}</div>
    </TeamLocked>
  ) : (
    <>{children}</>
  )
}
