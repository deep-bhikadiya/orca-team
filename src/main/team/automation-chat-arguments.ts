// Orca Team: on a team server an automation opens a chat, also when it was saved with arguments for a terminal.
// The chat takes its model, effort and permission from them, and says which of them it can't use.
import {
  hasExtraAgentArgs,
  mergeExtraAgentArgs
} from '#shared/agent-launch/startup/automation-extra-agent-args'
import { AGENT_SESSION_TURN_NOTICE_PRESENTATION } from '#shared/agent-session/journal/agent-session-turn-notice'
import type { Automation } from '#shared/automations/automation-definition'
import { automationCanonicalLaunchSetup } from '#shared/automations/launch/automation-canonical-launch-setup'
import { automationArgumentChoices } from '#shared/automations/launch/automation-launch-choices'
import type { AutomationLaunchSetup } from '#shared/automations/launch/automation-launch-types'
import { requireStructuredHost } from '../bots/hosts/bot-structured-host'
import { writeStructuredAgentSessionOrcaNote } from '../native-chat/agent-session-wire/structured-agent-session-orca-note'
import type { ChatHostRuntime } from '../runtime/session-tabs/chat/structured-chat-host-contract'
import { agentsRunOnlyInChats } from './agents-in-chats'

/** The launch setup a chat reads its options from, and the arguments that are no option of a chat. */
export function automationChatSetup(
  automation: Pick<Automation, 'agentId' | 'launchSetup'> & AutomationLaunchSetup
): {
  setup: AutomationLaunchSetup
  unused: string
} {
  const setup = automationCanonicalLaunchSetup(automation)
  if (!agentsRunOnlyInChats()) {
    return { setup, unused: '' }
  }
  const agent = automation.agentId
  const withoutOptions = (source: string | null | undefined): string => {
    const { analysis, recognized } = automationArgumentChoices(agent, source ?? '')
    return (analysis.cut(recognized) ?? source ?? '').trim()
  }
  const { extraAgentArgs, ...saved } = setup
  if (!hasExtraAgentArgs(extraAgentArgs)) {
    return { setup, unused: withoutOptions(saved.agentArgs) }
  }
  const merged = mergeExtraAgentArgs({
    agent,
    defaultArgs: saved.agentArgs,
    extraAgentArgs,
    shell: 'posix'
  })
  const unusedExtras = merged.ok ? withoutOptions(extraAgentArgs) : extraAgentArgs.trim()
  return {
    setup: merged.ok ? { ...saved, agentArgs: merged.agentArgs } : setup,
    unused: [withoutOptions(saved.agentArgs), unusedExtras].filter(Boolean).join(' ')
  }
}

/** The run goes on without them, so a failed note never fails it. */
export async function noteUnusedArguments(
  runtime: ChatHostRuntime,
  automation: Automation,
  runId: string,
  chatSessionId: string | null | undefined
): Promise<void> {
  const { unused } = automationChatSetup(automation)
  if (!unused || !chatSessionId) {
    return
  }
  try {
    const host = await requireStructuredHost(runtime)
    await writeStructuredAgentSessionOrcaNote(host, chatSessionId, `unused-arguments:${runId}`, {
      kind: 'status',
      text: `These arguments of the automation don't work in a chat, so this run goes on without them: ${unused}`,
      tone: 'notice',
      presentation: AGENT_SESSION_TURN_NOTICE_PRESENTATION
    })
  } catch (error) {
    console.warn('[automations] could not note the unused arguments in the chat:', error)
  }
}
