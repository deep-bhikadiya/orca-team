import React from 'react'
import { Eye } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { NativeChatPromptSlotNotices } from '@/components/native-chat/composer/controls/NativeChatComposerNotices'
import { NativeChatUsageLimitActionsProvider } from '@/components/native-chat/usage/NativeChatUsageLimitActions'
import { useTranslate } from '@/i18n/use-translate'
import { launchAgentInNewTabWithOutcome } from '@/lib/agent-session/launch/new-tab/launch-agent-in-new-tab'
import { captureAgentTabLaunchContext } from '@/lib/agent-session/launch/pane/agent-tab-launch-context'
import { createNonSecureContextUuid } from '../../../../shared/identifiers/non-secure-context-uuid'
import { isTuiAgent } from '../../../../shared/agent-launch/catalog/tui-agent-config'
import type { TeamChatReader } from './team-terminals'

type DockProps = React.ComponentProps<typeof NativeChatUsageLimitActionsProvider>

/** A chat's dock. The server refuses what a member does in someone else's chat, so there it says that instead. */
export function TeamChatDock({
  team,
  notices,
  worktreeId,
  ...dock
}: DockProps & {
  team: TeamChatReader
  notices: React.ComponentProps<typeof NativeChatPromptSlotNotices>['notices']
  worktreeId: string | null | undefined
}): React.JSX.Element {
  const { agent, groupId } = dock.pane
  if (team.canWrite || !dock.dock.shown) {
    return <NativeChatUsageLimitActionsProvider {...dock} />
  }
  return (
    <>
      <NativeChatPromptSlotNotices notices={notices} />
      <TeamChatReadOnly
        name={team.ownerName}
        onStartOwn={
          worktreeId && isTuiAgent(agent)
            ? () => {
                const context = captureAgentTabLaunchContext(worktreeId)
                launchAgentInNewTabWithOutcome({
                  requestId: createNonSecureContextUuid(),
                  focusIntent: context.focusIntent,
                  groupId: groupId ?? context.groupId,
                  agent,
                  worktreeId,
                  preferredSurface: 'chat',
                  launchSource: 'native_chat'
                })
              }
            : undefined
        }
      />
    </>
  )
}

function TeamChatReadOnly({
  name,
  onStartOwn
}: {
  name: string
  onStartOwn: (() => void) | undefined
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <div className="mx-auto w-full max-w-(--chat-content-max-width) px-3 pt-2 pb-4 sm:px-4">
      <div
        role="status"
        data-team-chat-read-only=""
        className="flex items-center gap-3 rounded-xl border border-input bg-card px-3.5 py-3 text-sm shadow-xs"
      >
        <Eye className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        <div className="min-w-0 flex-1">
          <p className="font-semibold text-foreground">
            {t('team.chat.readOnly', 'This is {{name}}’s chat. You can read it.', { name })}
          </p>
          <p className="text-xs text-muted-foreground">
            {t(
              'team.chat.askToShare',
              'To write here, ask a team admin to share this chat with you.'
            )}
          </p>
        </div>
        {onStartOwn ? (
          <Button size="sm" onClick={onStartOwn}>
            {t('team.chat.startOwn', 'Start your own chat')}
          </Button>
        ) : null}
      </div>
    </div>
  )
}
