// @vitest-environment happy-dom
// From what a team server sends to what a person sees, through Orca's own chat components.
import { cleanup, render, screen, within } from '@testing-library/react'
import { createRef } from 'react'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { useAppStore } from '@/store'
import type { AgentJournalMessageItem } from '../../../../shared/agent-session/journal/agent-session-journal-types'
import { projectQueuedMessageCards } from '../../../../shared/agent-session/view/structured-agent-session-queued-cards'
import { projectStructuredItemsToNativeChat } from '../../../../shared/agent-session/view/structured-agent-session-projection'
import { deriveNativeChatRowContent } from '../../../../shared/native-chat/transcript/row-content/native-chat-row-content'
import { NativeChatUserMessageRow } from './messages/rows/NativeChatUserMessageRow'
import { NativeChatQueuedMessageCard } from './queue/NativeChatQueuedMessageCard'

/** The text without what is only there to look at, such as the face beside a name. */
function readOut(element: HTMLElement): string | null {
  const copy = element.cloneNode(true)
  if (copy instanceof HTMLElement) {
    copy.querySelectorAll('[aria-hidden]').forEach((hidden) => hidden.remove())
  }
  return copy.textContent
}

const typedByBen = (text: string): AgentJournalMessageItem => ({
  kind: 'message',
  role: 'user',
  blocks: [{ type: 'text', text }],
  typedBy: { by: 'device', deviceId: 'device-1', account: 'Ben', accountId: 'team:ben' }
})

/** A chat with one prompt that Ben sent, and one that still waits for the agent. */
function BensChat() {
  const prompts = projectStructuredItemsToNativeChat([
    {
      itemId: 'orca:ben-1',
      revision: 1,
      sequence: 1,
      observedAt: 1,
      body: typedByBen('ship it')
    }
  ])
  const waiting = projectQueuedMessageCards(
    [
      {
        messageId: 'ben-2',
        position: 0,
        state: 'waiting',
        body: typedByBen('then tell Mia')
      }
    ],
    [],
    { agentWorking: true }
  )
  return (
    <TooltipProvider>
      <section aria-label="sent">
        {prompts.map((message) => {
          const { markdown, prose } = deriveNativeChatRowContent(message.blocks)
          return (
            <NativeChatUserMessageRow
              key={message.id}
              message={message}
              markdown={markdown}
              prose={prose}
              rowRef={createRef()}
              onRefolded={() => {}}
            />
          )
        })}
      </section>
      <ul aria-label="waiting">
        {waiting.map((card) => (
          <NativeChatQueuedMessageCard
            key={card.messageId}
            card={card}
            chatWorktreeId={null}
            showsSteerShortcut={false}
            agentWorking
            onSteer={() => {}}
            onDelete={() => {}}
          />
        ))}
      </ul>
    </TooltipProvider>
  )
}

function signIn(userId: string | null): void {
  useAppStore.setState({
    orcaProfileAuthStatus: userId
      ? {
          activeProfileId: 'profile-1',
          configured: true,
          state: 'connected',
          persistence: 'encrypted',
          cloud: { cloudProfileId: 'cloud-1', userId, email: 'ben@example.com', linkedAt: 1 }
        }
      : null
  })
}

beforeEach(() => signIn(null))
afterEach(() => {
  cleanup()
  signIn(null)
})

it.each([
  { viewer: 'somebody who is not signed in to Orca itself', userId: null },
  { viewer: 'Ben himself', userId: 'team:ben' }
])('shows who wrote a prompt, sent or waiting, and no computer, to $viewer', ({ userId }) => {
  signIn(userId)
  render(<BensChat />)

  const sent = screen.getByRole('region', { name: 'sent' })
  expect(sent.textContent).toContain('ship it')
  // The whole tag: a computer's name would stand behind the person's.
  expect(readOut(within(sent).getByTitle('Written by Ben'))).toBe('Ben')
  expect(sent.querySelector('[data-team-face]')?.textContent).toBe('B')

  const waiting = screen.getByRole('list', { name: 'waiting' })
  expect(waiting.textContent).toContain('then tell Mia')
  expect(readOut(within(waiting).getByTitle('Written by Ben'))).toBe('FromBen')
})
