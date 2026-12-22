// Orca Team: a team server's tool servers are shared, so a member sees and uses them but can't change them.
import React, { createContext, useContext, type ReactNode } from 'react'
import { TeamAdminsOnlyNote, TeamLocked } from '@/components/settings/team/TeamAdminOnly'
import { useTeamAdminsOnlyNote } from '@/runtime/team/team-admins-only'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'

const Locked = createContext(false)

export const useMcpServersLocked = (): boolean => useContext(Locked)

export function McpServersLock({
  target,
  children
}: {
  target: RuntimeClientTarget
  children: ReactNode
}): React.JSX.Element {
  const note = useTeamAdminsOnlyNote({ target, onServer: true })
  return (
    <Locked.Provider value={note !== null}>
      {note ? <TeamAdminsOnlyNote>{note}</TeamAdminsOnlyNote> : null}
      {children}
    </Locked.Provider>
  )
}

export function McpServerControls({ children }: { children: ReactNode }): React.JSX.Element {
  return useMcpServersLocked() ? (
    <TeamLocked locked>
      {/* The page's own spacing: its groups are inside the fieldset now. */}
      <div className="flex flex-col gap-10">{children}</div>
    </TeamLocked>
  ) : (
    <>{children}</>
  )
}
