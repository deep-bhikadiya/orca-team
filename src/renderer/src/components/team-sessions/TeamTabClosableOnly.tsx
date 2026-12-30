import React from 'react'
import { useTeamTabClosable } from './team-terminals'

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
