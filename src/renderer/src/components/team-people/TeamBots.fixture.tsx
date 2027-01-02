// Orca Team: bots as the owner of a team server sees everyone's, and as a member finds the server-wide settings locked.
import { useAppStore } from '@/store'
import { readBotGroups } from '@/lib/bot-group-catalog-snapshot'
import {
  type BotSettingsPage,
  botSettingsKey,
  setBotSettingsPlace
} from '@/lib/bots/settings/bot-settings-place'
import { noteTeamMemberHost } from '@/runtime/team/team-admins-only'
import { BotHoverDetails, useBotRowDetails } from '@/components/bots/sidebar/rows/BotHoverDetails'
import { BotGroupRow } from '@/components/bots/sidebar/rows/BotGroupRow'
import { BotRow } from '@/components/bots/sidebar/rows/BotRow'
import { BotPanelHeader } from '@/components/bots/panel/BotPanelHeader'
import { BotSettingsView } from '@/components/bots/settings-view/BotSettingsView'
import { ImportBotDialog } from '@/components/bots/create/ImportBotDialog'
import { AddBotToolDialog } from '@/components/bots/tools/AddBotToolDialog'
import { ConfirmationDialogProvider } from '@/components/dismiss/confirmation/confirmation-dialog'
import { BotComputerGroup } from '@/components/settings/bots/BotSettingsGroups'
import { BotGroupMembersDialog } from '@/components/bots/groups/BotGroupMembersDialog'
import BotTemplatesDialog from '@/components/bots/templates/BotTemplatesDialog'
import { webhookSummaryFixture } from '@/components/bots/webhooks/webhook-summary.test-fixture'
import {
  NativeChatBotBlockCardSurface,
  type NativeChatBlockBotCard
} from '@/components/native-chat/NativeChatBotCardSurface'
import {
  NativeChatVisualOwnerContext,
  type NativeChatVisualOwner
} from '@/lib/agent-session/tab-identity/native-chat-visual-owner'
import type { Bot } from '#shared/bot-types'
import { defineFixture } from '../../component-fixtures/component-fixture'
import {
  bots,
  crew,
  digest,
  home,
  release,
  store,
  stub,
  TEAM,
  triage
} from './team-bots-stage.test-fixture'

function Hover({ owner }: { owner: Bot }): React.JSX.Element {
  const details = useBotRowDetails(owner, home(owner))
  return (
    <div className="w-[300px] rounded-md border border-border bg-popover p-3 text-xs text-popover-foreground shadow-md">
      <BotHoverDetails
        bot={owner}
        details={details}
        showHostOnFocus={false}
        onOpenHome={() => {}}
      />
    </div>
  )
}

const noPicture: Parameters<typeof BotPanelHeader>[0]['picture'] = {
  value: { kind: 'mascot', index: 0 },
  custom: null,
  pick: () => {},
  upload: () => {},
  undo: () => {},
  color: null,
  pickColor: () => {},
  outfit: null,
  pickOutfit: () => {},
  beginIntake: () => () => {}
}

function Rows({ width }: { width: number }): React.JSX.Element {
  return (
    <div
      className="flex flex-col rounded-lg border border-border bg-worktree-sidebar py-1 pr-1.5 text-worktree-sidebar-foreground"
      style={{ width }}
    >
      {bots.map((owner) => (
        <BotRow
          key={owner.id}
          bot={owner}
          home={home(owner)}
          isActive={owner === triage}
          onOpen={() => {}}
        />
      ))}
      {readBotGroups().map((group) => (
        <BotGroupRow
          key={group.id}
          group={group}
          home={home(crew)}
          members={[triage, digest]}
          isActive={false}
          onOpen={() => {}}
          onManageMembers={() => {}}
          onDelete={() => {}}
        />
      ))}
    </div>
  )
}

export const everyonesInSidebar = defineFixture({
  width: 980,
  store,
  setup: () => stub(false),
  render: () => (
    <ConfirmationDialogProvider>
      <div className="flex items-start gap-4 bg-background p-3">
        <div className="flex flex-col gap-3">
          <Rows width={280} />
          <Rows width={196} />
        </div>
        <div className="flex flex-col gap-3">
          <Hover owner={triage} />
          <Hover owner={digest} />
        </div>
        <div className="@container flex w-[260px] flex-col gap-3 bg-sidebar p-2">
          {bots.map((owner) => (
            <BotPanelHeader
              key={owner.id}
              bot={owner}
              now={{ needsYou: 0, working: 0 }}
              quiet={{ running: null, next: null }}
              picture={noPicture}
            />
          ))}
        </div>
      </div>
    </ConfirmationDialogProvider>
  )
})

const signedOut = {
  'orcaAccount.status': { state: 'signed-out', storage: { kind: 'os-keychain' } }
}

const settingsOf = (isMember: boolean) => ({
  width: 784,
  store,
  setup: () => stub(isMember, release, signedOut),
  render: () => (
    <ConfirmationDialogProvider>
      <div className="settings-view-shell px-4">
        <BotComputerGroup
          computer={{ hostId: TEAM, name: 'Team server', local: false, state: 'live' }}
        />
      </div>
    </ConfirmationDialogProvider>
  )
})

export const everyonesInSettings = defineFixture(settingsOf(false))
export const membersSettings = defineFixture({
  ...settingsOf(true),
  width: 560
})

const page = (isMember: boolean, shown: Bot, at: BotSettingsPage | null) => ({
  width: 440,
  store,
  setup: () => {
    stub(isMember)
    setBotSettingsPlace('panel', { botKey: botSettingsKey(shown), page: at })
  },
  render: () => (
    <ConfirmationDialogProvider>
      <div className="flex h-[620px] flex-col bg-sidebar">
        <BotSettingsView bot={shown} host="panel" onExit={() => {}} onDeleted={() => {}} />
      </div>
    </ConfirmationDialogProvider>
  )
})

export const someonesPage = defineFixture(page(false, triage, null))
export const stoppedPage = defineFixture(page(false, digest, null))
export const membersPage = defineFixture(page(true, release, null))
export const membersWhoCanAsk = defineFixture(page(true, release, 'who-can-ask'))
export const membersSharing = defineFixture(page(true, release, 'sharing'))
export const membersTools = defineFixture(page(true, release, 'tools'))

export const membersNewTool = defineFixture({
  width: 560,
  store,
  setup: () => stub(true),
  render: () => <AddBotToolDialog bot={release} open onOpenChange={() => {}} />
})

export const membersImport = defineFixture({
  width: 560,
  store: {
    ...store,
    settings: { ...store.settings, activeRuntimeEnvironmentId: 'team' }
  },
  setup: () => {
    stub(true)
    useAppStore.setState({ activeWorkspaceExecutionHostId: TEAM })
  },
  render: () => (
    <ConfirmationDialogProvider>
      <ImportBotDialog open onOpenChange={() => {}} />
    </ConfirmationDialogProvider>
  )
})

const inSlack = {
  ...release,
  slack: { appId: 'A1', teamId: 'T1' },
  members: [{ id: 'U2', name: 'Nora', source: 'slack' as const }]
}

/** A bot an admin connected to Slack, with a webhook and an app that waits for a sign-in, on a signed-out server. */
const connected = {
  'webhooks.list': { hooks: [webhookSummaryFixture({ botId: release.id })] },
  'webhooks.calls': { calls: [] },
  ...signedOut,
  'bots.tools.list': {
    agent: 'claude',
    own: [
      {
        name: 'sentry',
        detail: 'https://mcp.sentry.dev/mcp',
        remote: true,
        signIn: { state: 'signed-out' }
      }
    ],
    inherited: []
  }
}

const press = async (name: string): Promise<void> => {
  const settle = () => new Promise((resolve) => setTimeout(resolve, 400))
  await settle()
  const buttons = [...document.querySelectorAll<HTMLElement>('button')]
  buttons.find((button) => button.textContent?.trim() === name)?.click()
  await settle()
}

const connectors = page(true, inSlack, 'connectors')
const connectorsPage = (opened?: string) => ({
  ...connectors,
  setup: () => {
    connectors.setup()
    stub(true, inSlack, connected)
  },
  ...(opened ? { interact: () => press(opened) } : {})
})

export const membersConnectors = defineFixture(connectorsPage())
export const membersSlack = defineFixture(connectorsPage('Slack'))
export const membersWebhooks = defineFixture(connectorsPage('Webhooks'))
export const membersApp = defineFixture(connectorsPage('Sentry'))

const chatOwner: NativeChatVisualOwner = {
  target: { kind: 'environment', environmentId: 'team' },
  sessionId: 's-1',
  worktreeId: 'w-1'
}

const cards: NativeChatBlockBotCard[] = [
  { kind: 'connectorOffer', value: { botId: release.id, source: 'linear' } },
  { kind: 'connectorOffer', value: { botId: release.id, source: 'google' } },
  { kind: 'connectorOffer', value: { botId: release.id, source: 'webhook' } },
  { kind: 'composioSetup', value: { botId: release.id, card: 'key' } }
]

const chat = (isMember: boolean) => ({
  width: 560,
  store,
  setup: () => stub(isMember, release, connected),
  render: () => (
    <ConfirmationDialogProvider>
      <NativeChatVisualOwnerContext.Provider value={chatOwner}>
        <div className="flex flex-col gap-3 p-4">
          {cards.map((card) => {
            const messageId = `${card.kind}-${'source' in card.value ? card.value.source : ''}`
            return (
              <NativeChatBotBlockCardSurface
                key={messageId}
                card={card}
                context={{ messageId, timestamp: null, fallback: 'Fallback line' }}
              />
            )
          })}
        </div>
      </NativeChatVisualOwnerContext.Provider>
    </ConfirmationDialogProvider>
  )
})

export const membersCards = defineFixture(chat(true))
export const adminsCards = defineFixture(chat(false))

const group = (isNew: boolean) => ({
  width: 560,
  store,
  setup: () => stub(false),
  render: () => (
    <ConfirmationDialogProvider>
      <BotGroupMembersDialog group={isNew ? undefined : readBotGroups()[0]} onClose={() => {}} />
    </ConfirmationDialogProvider>
  )
})

export const newGroup = defineFixture(group(true))
export const someonesGroup = defineFixture(group(false))

export const membersTemplates = defineFixture({
  width: 1000,
  store,
  setup: () => {
    stub(true)
    // As in a browser, whose own server is the team's.
    noteTeamMemberHost({ kind: 'local' }, true)
  },
  render: () => <BotTemplatesDialog />,
  interact: async () => {
    document
      .querySelector('span.grid[tabindex]')
      ?.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerType: 'mouse' }))
    await new Promise((resolve) => setTimeout(resolve, 900))
  }
})
