import React from 'react'
import { useTeamSession, useTeamTabClosable } from './team-terminals'

/** Around a close button: the server refuses to stop another person's session for someone who only sees it. */
export function TeamTabClosableOnly({
  tabId = '',
  children
}: {
  /** The terminal tab that the button closes, if it closes one. */
  tabId?: string
  children: React.ReactNode
}): React.JSX.Element | null {
  return useTeamTabClosable(tabId) ? <>{children}</> : null
}

/** Around what changes a terminal itself, such as its size: nothing for someone who may only look at it. */
export function TeamTerminalUsableOnly({
  ptyId,
  children
}: {
  ptyId: string
  children: React.ReactNode
}): React.JSX.Element | null {
  const session = useTeamSession(ptyId)
  const looksOnly = session?.owner && (session.access === 'view' || session.access === 'none')
  return looksOnly ? null : <>{children}</>
}
