// Orca Team: what a member can't do with their own bot, because it reaches the whole server.
import { createContext, useContext, useMemo, type ReactNode } from 'react'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'
import { useNativeChatVisualOwner } from '@/lib/agent-session/tab-identity/native-chat-visual-owner'
import { botHostTarget } from '@/lib/bot-hosts'
import { ConnectorMemberReason } from '@/lib/bots/settings/bot-connector-page'
import {
  useTeamAdminsOnly,
  useTeamAdminsOnlyNote,
  useTeamMemberHosts
} from '@/runtime/team/team-admins-only'
import type { BotConnectorEntry } from '#shared/bots/connectors/bot-connector-entries'
import {
  LOCAL_EXECUTION_HOST_ID,
  type ExecutionHostId
} from '#shared/execution-host/execution-host'
import type { NativeChatBlockBotCardKind } from '#shared/native-chat/bot-cards/native-chat-bot-card-kind'
import { TeamAdminsOnlyNote } from './TeamAdminOnly'
import { teamBotHostBlockedHint } from './team-bot-hosts'

type OnHost = { hostId: ExecutionHostId }

/** Whether this person is a plain member of the team server that a bot is on. */
export const useTeamMembersBot = ({ hostId }: OnHost): boolean =>
  useTeamAdminsOnly({ target: botHostTarget(hostId), onServer: true })

const NoCommands = createContext(false)

/** Whether the tool being edited may not run a command: it would run as the server's own user. */
export const useBotToolCommandsLocked = (): boolean => useContext(NoCommands)

export function BotToolCommandsLock({
  bot,
  children
}: {
  bot: OnHost
  children: ReactNode
}): React.JSX.Element {
  const locked = useTeamMembersBot(bot)
  return <NoCommands.Provider value={locked}>{children}</NoCommands.Provider>
}

export function BotToolCommandsLockNote(): React.JSX.Element | null {
  const t = useTranslate()
  return useBotToolCommandsLocked() ? (
    <TeamAdminsOnlyNote>
      {t(
        'team.bots.commandToolsAdminsOnly',
        'Only team admins can add a tool that runs a command. You can add one that has a web address.'
      )}
    </TeamAdminsOnlyNote>
  ) : null
}

/** Why bots of other apps can't be brought to a server, or null while they can. */
export function useTeamBotImportNote(hostId: ExecutionHostId): string | null {
  const t = useTranslate()
  return useTeamMembersBot({ hostId })
    ? t('team.bots.importAdminsOnly', 'Only team admins can import bots from other apps.')
    : null
}

/** Why a browser can't make a bot from a shared link on its server, or null. The app can, on its own computer. */
export function useTeamBotLinkNote(): string | null {
  const t = useTranslate()
  return useTeamMembersBot({ hostId: LOCAL_EXECUTION_HOST_ID })
    ? teamBotHostBlockedHint('team-link', t)
    : null
}

/** The chat cards that change what every bot on the server shares. A Connect card locks its own action. */
const SHARED_SETUP_CARDS: ReadonlySet<NativeChatBlockBotCardKind> = new Set([
  'googleSetup',
  'composioSetup'
])

export function useTeamChatCardNote(kind: NativeChatBlockBotCardKind): string | null {
  const note = useTeamAdminsOnlyNote({ target: useNativeChatVisualOwner()?.target, onServer: true })
  return SHARED_SETUP_CARDS.has(kind) ? note : null
}

/** Shows why a button is off on hover: the button itself takes no pointer then. */
export function TeamOffReason({
  reason,
  children
}: {
  reason: string | null
  children: ReactNode
}): React.JSX.Element {
  return reason ? (
    <Tooltip>
      <TooltipTrigger asChild>
        <span tabIndex={0} className="grid">
          {children}
        </span>
      </TooltipTrigger>
      <TooltipContent side="bottom" sideOffset={6} className="max-w-72">
        {reason}
      </TooltipContent>
    </Tooltip>
  ) : (
    <>{children}</>
  )
}

/** What a member looks after themselves: the apps their bot has as tools, and its webhooks. */
export const isTeamMembersConnector = (kind: BotConnectorEntry['kind']): boolean =>
  kind === 'app' || kind === 'webhooks'

/** A connector's row and page: only to look at for a member, unless it is theirs to look after. */
export function TeamConnectorLimit({
  bot,
  kind,
  children
}: {
  bot: OnHost
  kind: BotConnectorEntry['kind']
  children: ReactNode
}): React.JSX.Element {
  const reason = useContext(ConnectorMemberReason)
  const note = useTeamAdminsOnlyNote({ target: botHostTarget(bot.hostId), onServer: true })
  return (
    <ConnectorMemberReason.Provider value={reason ?? (isTeamMembersConnector(kind) ? null : note)}>
      {children}
    </ConnectorMemberReason.Provider>
  )
}

export function TeamConnectorsNote({ bot }: { bot: OnHost }): React.JSX.Element | null {
  const t = useTranslate()
  return useTeamMembersBot(bot) ? (
    <div className="px-2">
      <TeamAdminsOnlyNote>
        {t(
          'team.bots.connectAdminsOnly',
          'Only team admins can connect bots to Slack, GitHub and other services.'
        )}
      </TeamAdminsOnlyNote>
    </div>
  ) : null
}

/** Without the servers where this person is a member: only an admin can answer there, so it would be asked forever. */
export function useAnswerableOnBotHosts<T>(
  byHost: ReadonlyMap<ExecutionHostId, T>
): ReadonlyMap<ExecutionHostId, T> {
  const isMemberOn = useTeamMemberHosts()
  const membersHosts = [...byHost.keys()].filter((id) => isMemberOn(botHostTarget(id))).join('\n')
  return useMemo(() => {
    if (!membersHosts) {
      return byHost
    }
    const leftOut = new Set(membersHosts.split('\n'))
    return new Map([...byHost].filter(([id]) => !leftOut.has(id)))
  }, [byHost, membersHosts])
}
