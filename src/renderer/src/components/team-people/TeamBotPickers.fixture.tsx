// Orca Team: where the owner of a team server picks one of everyone's bots, and the banner of a bot that stands still.
import AutomationProjectCombobox from '@/components/automations/authoring/AutomationProjectCombobox'
import { refreshBotPurposes } from '@/components/bots/create/use-bot-purposes'
import { HandToBotFlow } from '@/components/bots/hand-to-bot/HandToBotFlow'
import { BotPausedBanner } from '@/components/bots/home-chat/BotPausedBanner'
import { BotItemAssigneeRow } from '@/components/bots/items/BotItemAssigneeMenu'
import { SendTaskToBotFlow } from '@/components/bots/send-to-bot/SendTaskToBotFlow'
import { ConfirmationDialogProvider } from '@/components/dismiss/confirmation/confirmation-dialog'
import { makeWorktree } from '@/components/sidebar/worktree-card-slot-fixture-seeds'
import WorktreeJumpPalette from '@/components/worktree-jump/WorktreeJumpPalette'
import { makeTestBotItem } from '#shared/bots/items/bot-item.test-fixture'
import { defineFixture } from '../../component-fixtures/component-fixture'
import { bots, digest, release, store, stub, TEAM, triage } from './team-bots-stage.test-fixture'

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** A picker of bots as the owner sees it, with what each bot is for. */
const picker = (content: () => React.JSX.Element, interact?: () => Promise<void>) => ({
  width: 560,
  store,
  setup: () => {
    stub(false, release, {
      'bots.roster': { bots: bots.map(({ id }) => ({ id, specialty: 'Sorts what comes in' })) }
    })
    void refreshBotPurposes()
  },
  render: () => <ConfirmationDialogProvider>{content()}</ConfirmationDialogProvider>,
  interact: interact ?? (() => wait(300).then(() => {}))
})

export const pausedAndStopped = defineFixture(
  picker(() => (
    <div className="flex flex-col gap-3 bg-background">
      <BotPausedBanner bot={{ ...triage, paused: true }} />
      <BotPausedBanner bot={{ ...digest, paused: true }} />
    </div>
  ))
)

export const everyonesForTask = defineFixture(
  picker(() => (
    <SendTaskToBotFlow
      request={{
        key: 1,
        task: { provider: 'github', url: 'https://github.com/acme/shop/issues/7', number: 7 },
        title: 'The cart forgets its items',
        surface: 'list'
      }}
    />
  ))
)

export const everyonesForWorkspace = defineFixture(
  picker(() => (
    <HandToBotFlow
      request={{
        key: 1,
        worktree: {
          ...makeWorktree({ id: 'wt-cart', name: 'Fix the cart', agents: [] }, 0),
          hostId: TEAM
        }
      }}
    />
  ))
)

export const everyonesForItem = defineFixture(
  picker(
    () => (
      <dl className="grid h-[220px] grid-cols-[auto_1fr] content-start gap-x-4 bg-background p-3 text-xs">
        <BotItemAssigneeRow
          bot={triage}
          item={makeTestBotItem(7, {
            owner: { botId: triage.id, name: triage.name },
            status: 'working'
          })}
        />
      </dl>
    ),
    async () => {
      document
        .querySelector('button[aria-label^="Assignee:"]')
        ?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }))
      await wait(300)
    }
  )
)

export const everyonesForAutomation = defineFixture(
  picker(
    () => (
      <div className="h-[260px] bg-background p-3">
        <AutomationProjectCombobox
          repos={[]}
          value=""
          onValueChange={() => {}}
          bots={bots}
          selectedBot={triage}
          triggerClassName="w-[280px]"
        />
      </div>
    ),
    async () => {
      document.querySelector<HTMLElement>('button[role="combobox"]')?.click()
      await wait(300)
    }
  )
)

export const everyonesInPalette = defineFixture({
  ...picker(
    () => <WorktreeJumpPalette />,
    async () => {
      await wait(600)
      document.querySelector('[cmdk-input]')?.dispatchEvent(
        new InputEvent('beforeinput', {
          inputType: 'insertText',
          data: '@',
          bubbles: true,
          cancelable: true
        })
      )
      await wait(300)
    }
  ),
  width: 900,
  store: { ...store, activeModal: 'worktree-palette', fetchFolderWorkspaces: async () => {} }
})
