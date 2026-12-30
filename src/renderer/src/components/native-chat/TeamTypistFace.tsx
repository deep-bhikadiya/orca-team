import React, { useContext } from 'react'
import { NativeChatMarkdownImageOwnerContext } from './media/images/native-chat-markdown-image-owner'
import {
  TEAM_TYPIST,
  type PersonTypist
} from '#shared/agent-session/journal/agent-journal-typed-by'
import { TeamFace } from '../team-people/TeamFace'

/** Beside the name of a teammate who wrote in a shared chat; nothing for anyone else. */
export function TeamTypistFace({
  typist,
  className
}: {
  typist: PersonTypist
  className?: string
}): React.JSX.Element | null {
  const target = useContext(NativeChatMarkdownImageOwnerContext)?.runtimeContext?.target ?? null
  return typist.team ? (
    <TeamFace
      target={target}
      userId={typist.accountId.slice(TEAM_TYPIST.length)}
      name={typist.name}
      className={className}
    />
  ) : null
}
