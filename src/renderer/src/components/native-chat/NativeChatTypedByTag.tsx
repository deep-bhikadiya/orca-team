import { Badge } from '@/components/ui/badge'
import { TeamTypistFace } from './TeamTypistFace'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import {
  otherPersonTypistWords,
  typistOtherThanViewer,
  type PersonTypist
} from '../../../../shared/agent-session/journal/agent-journal-typed-by'

/** The typist when it is someone other than this window's Orca account, else undefined. */
export function useOtherPersonTypist(typist: PersonTypist | undefined): PersonTypist | undefined {
  const viewer = useAppStoreKey(
    'orcaProfileAuthStatus',
    (orcaProfileAuthStatus) => orcaProfileAuthStatus?.cloud?.userId
  )
  return typistOtherThanViewer(typist, viewer)
}

/** "Sam Lee · Sam's MacBook Pro" over a message another person typed on their paired computer. */
export function NativeChatTypedByTag({ typist }: { typist: PersonTypist }): React.JSX.Element {
  const t = useTranslate()
  const { name, computer, label } = otherPersonTypistWords(typist, t)
  return (
    <Badge variant="chatSender" title={label}>
      <TeamTypistFace typist={typist} />
      <span className="min-w-0 truncate font-medium text-chat-foreground">{name}</span>
      {computer ? (
        <>
          <span aria-hidden>·</span>
          <span className="min-w-0 truncate">{computer}</span>
        </>
      ) : null}
    </Badge>
  )
}

/** The queued card's "From Sam Lee · Sam's MacBook Pro", worded like an agent's "From". */
export function NativeChatTypedByQueuedLine({
  typist
}: {
  typist: PersonTypist
}): React.JSX.Element {
  const t = useTranslate()
  const { name, computer, label } = otherPersonTypistWords(typist, t)
  return (
    <div
      className="flex min-w-0 max-w-full items-center text-xs text-chat-foreground-faint"
      title={label}
    >
      <span className="shrink-0">
        {t('components.native-chat.queuedMessages.fromSender', 'From')}
      </span>
      <TeamTypistFace typist={typist} className="ml-2 -mr-1" />
      <span className="min-w-0 truncate pr-1 pl-2">{name}</span>
      {computer ? (
        <>
          <span aria-hidden className="shrink-0 pr-1">
            ·
          </span>
          <span className="min-w-0 truncate">{computer}</span>
        </>
      ) : null}
    </div>
  )
}
