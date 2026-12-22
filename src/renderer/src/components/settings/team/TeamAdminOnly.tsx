// Orca Team: turns off settings that the team server would refuse from a member.
import { createContext, useContext, useId, type ReactNode } from 'react'
import { Lock } from 'lucide-react'
import { cn } from '@/lib/class-names'
import { useTeamAdminsOnlyNote, type TeamAdminsOnlyScope } from '@/runtime/team/team-admins-only'

const AlreadyOff = createContext(false)

// Menus open on pointerdown, which a button turned off by its fieldset still receives.
const OFF_CLASS = 'min-w-0 [&_:disabled]:pointer-events-none'

/** For a page that shows the note once itself. */
export function TeamLocked({
  locked,
  children
}: {
  locked: boolean
  children: ReactNode
}): React.JSX.Element {
  return locked ? (
    <fieldset disabled className={OFF_CLASS}>
      {children}
    </fieldset>
  ) : (
    <>{children}</>
  )
}

export function TeamAdminsOnlyNote({
  id,
  children
}: {
  id?: string
  children: ReactNode
}): React.JSX.Element {
  return (
    <p id={id} className="flex items-center gap-1.5 py-2 text-xs text-muted-foreground">
      <Lock aria-hidden className="size-3 shrink-0" />
      {children}
    </p>
  )
}

/** Shows its children unchanged, except to a member of the team server that `target` names. */
export function TeamAdminOnly({
  className,
  children,
  ...scope
}: TeamAdminsOnlyScope & { className?: string; children: ReactNode }): React.JSX.Element {
  const note = useTeamAdminsOnlyNote(scope)
  const noteId = useId()
  if (useContext(AlreadyOff) || !note) {
    return <>{children}</>
  }
  return (
    <AlreadyOff.Provider value>
      <fieldset
        disabled
        aria-describedby={noteId}
        data-team-admin-only=""
        className={cn(OFF_CLASS, className)}
      >
        {children}
        <TeamAdminsOnlyNote id={noteId}>{note}</TeamAdminsOnlyNote>
      </fieldset>
    </AlreadyOff.Provider>
  )
}
