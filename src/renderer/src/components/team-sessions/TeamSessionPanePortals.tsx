import React, { useEffect } from 'react'
import { createPortal } from 'react-dom'
import { Eye, Keyboard, Lock } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import type { ManagedPane } from '@/lib/pane-manager/pane-manager-types'
import { TeamFace } from '../team-people/TeamFace'
import { useTeamSession } from './team-terminals'

type Pane = Pick<ManagedPane, 'id' | 'container' | 'terminal'>

/** Tells a member whose session a pane shows and whether they can type in it. */
export function TeamSessionPanePortals({
  panes,
  ptyIdOf
}: {
  panes: readonly Pane[]
  ptyIdOf: (paneId: number) => string | null | undefined
}): React.JSX.Element {
  return (
    <>
      {panes.map((pane) =>
        createPortal(
          <TeamSessionNotice pane={pane} ptyId={ptyIdOf(pane.id)} />,
          pane.container,
          `team-session-${pane.id}`
        )
      )}
    </>
  )
}

/** The server ignores what they type; not taking it here keeps the app from resending it. */
function takeNoTyping(terminal: Pane['terminal']): () => void {
  terminal.options.disableStdin = true
  return () => {
    terminal.options.disableStdin = false
  }
}

function TeamSessionNotice({
  pane,
  ptyId
}: {
  pane: Pane
  ptyId: string | null | undefined
}): React.JSX.Element | null {
  const t = useTranslate()
  const session = useTeamSession(ptyId)
  const access = session?.owner ? session.access : undefined
  const readOnly = access === 'view' || access === 'none'
  const { terminal } = pane
  useEffect(() => (readOnly ? takeNoTyping(terminal) : undefined), [readOnly, terminal])
  if (!session?.owner || !access || access === 'own' || access === 'manage') {
    return null
  }
  const name = session.owner.displayName
  const target = { kind: 'environment', environmentId: session.environmentId } as const
  if (access === 'none') {
    return (
      <div className="absolute inset-0 z-50 flex flex-col items-center justify-center gap-2 bg-background p-6 text-center">
        <TeamFace target={target} userId={session.owner.id} name={name} className="size-10" />
        <Lock className="size-4 text-muted-foreground" aria-hidden />
        <p className="text-sm font-medium text-foreground">
          {t('team.session.private', 'This is {{name}}’s session', { name })}
        </p>
        <p className="text-xs text-muted-foreground">
          {t('team.session.askAdmin', 'Ask a team admin to share it with you.')}
        </p>
      </div>
    )
  }
  const Icon = access === 'view' ? Eye : Keyboard
  return (
    <div
      role="status"
      className="absolute right-2 bottom-2 z-50 flex items-center gap-1.5 rounded-full border border-border bg-card px-2.5 py-1 text-xs font-medium text-card-foreground shadow-xs"
    >
      <TeamFace target={target} userId={session.owner.id} name={name} />
      <Icon className="size-3 text-muted-foreground" aria-hidden />
      {access === 'view'
        ? t('team.session.sharedView', '{{name}}’s session · View only', { name })
        : t('team.session.sharedControl', '{{name}}’s session · You can type', { name })}
    </div>
  )
}
