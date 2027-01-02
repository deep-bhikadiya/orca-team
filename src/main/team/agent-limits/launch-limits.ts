// Orca Team: refuses a blocked model, effort level or speed before anything is made for it: a workspace, a worker, an
// automation or a bot. Each message is checked as well, so this is only to say it earlier.
import type { TuiAgent } from '#shared/agent-launch/catalog/tui-agent'
import type { Automation } from '#shared/automations/automation-definition'
import { automationLaunchInputs } from '#shared/automations/launch/automation-launch-choices'
import { applyAutomationLaunchSetupPatch } from '#shared/automations/launch/automation-launch-setup'
import { limitOf } from '#shared/team/agent-limits'
import type { BotCreateParams, BotUpdateParams } from '#shared/rpc-contract/bots-params'
import type { AgentLaunchParams } from '#shared/rpc-contract/agent-launch/agent-launch-params'
import { OrchestrationError } from '../../runtime/orchestration/orchestration-error'
import {
  createWorkerLaunchReceipt,
  formatDroppedInheritedLaunchWarning,
  type resolveWorkerLaunchPreferences
} from '../../runtime/rpc/methods/orchestration/worker/start/launch/worker-launch-preferences'
import { InvalidArgumentError } from '../../runtime/rpc/core'
import { automationChatSetup } from '../automation-chat-arguments'
import {
  callerChoiceRefusal,
  callerPickRefusal,
  readyTeamDirectory,
  runsOn,
  settle
} from './limits-in-force'
import { leavesAutomationUnlimited } from './limited-people'
import type { AgentChoice } from './agent-choice'

/** `Refusal` is the error that says nothing was started yet. */
export async function refuseBlockedLaunch(
  params: Pick<AgentLaunchParams, 'agent' | 'chatOptions' | 'sessionOptions'>,
  Refusal: new (message: string) => Error
): Promise<void> {
  const { agent, chatOptions, sessionOptions } = params
  // `chatOptions` are saved ones, such as an automation's: nobody picked them just now.
  const refusal = await callerChoiceRefusal(agent, chatOptions ?? sessionOptions ?? {}, {
    saved: chatOptions !== undefined
  })
  if (refusal) {
    throw new Refusal(refusal)
  }
}

type WorkerLaunch = ReturnType<typeof resolveWorkerLaunchPreferences>

/** What a worker takes over from an earlier one is dropped with a warning, as where its agent can't take it. */
export async function workerLaunchWithinLimits(
  args: {
    agent: TuiAgent
    model?: string
    effort?: string
    inheritedLaunchPreferences?: boolean
  },
  launch: WorkerLaunch
): Promise<WorkerLaunch> {
  const { agent, model, effort } = args
  const refusal =
    (model || effort) &&
    (await callerChoiceRefusal(agent, { ...(model && { model }), ...(effort && { effort }) }))
  if (!refusal) {
    return launch
  }
  if (!args.inheritedLaunchPreferences) {
    throw new OrchestrationError('invalid_argument', refusal)
  }
  return {
    preferences: undefined,
    receipt: createWorkerLaunchReceipt({ agent }),
    warning: formatDroppedInheritedLaunchWarning(args, refusal)
  }
}

type AutomationEdit = Parameters<typeof applyAutomationLaunchSetupPatch>[0] & { prompt?: string }

/** `current` is the automation that `edit` changes; absent for a new one. */
export async function refuseBlockedAutomation(
  edit: AutomationEdit,
  current?: Automation
): Promise<void> {
  const agentId = edit.agentId ?? current?.agentId
  if (!agentId) {
    return
  }
  let saved: AgentChoice
  try {
    saved = automationChoice({ ...applyAutomationLaunchSetupPatch(edit, current), agentId })
  } catch {
    // Saving it fails on the same, in its own words.
    return
  }
  if (current && edit.prompt !== undefined && edit.prompt !== current.prompt) {
    await refuseUnlimitedPrompt(agentId, saved, current.id)
  }
  const before = current?.agentId === agentId ? automationChoice(current) : undefined
  const refusal = before
    ? await callerPickRefusal(agentId, changedPicks(before, saved))
    : await callerChoiceRefusal(agentId, saved)
  if (refusal) {
    throw new InvalidArgumentError(refusal)
  }
}

/** Words of someone who is limited don't run on what only the automation's own person may use. */
async function refuseUnlimitedPrompt(
  agentId: string,
  saved: AgentChoice,
  automationId: string
): Promise<void> {
  const directory = await readyTeamDirectory()
  const limit = directory && limitOf(directory.agentLimits, agentId)
  if (!limit || !leavesAutomationUnlimited(directory, automationId)) {
    return
  }
  const settled = await settle(agentId, limit, saved)
  if ('blocked' in settled || !runsOn(agentId, settled.choice, saved)) {
    throw new InvalidArgumentError(
      "This automation runs as an owner or admin, on a model, effort level or speed that members of this team can't use. Change it in Orca instead, and it will run as you."
    )
  }
}

const automationChoice = (automation: Parameters<typeof automationChatSetup>[0]): AgentChoice =>
  automationLaunchInputs(automation.agentId, automationChatSetup(automation).setup)
    .chatSessionOptions ?? {}

type BotLaunch = { model?: string; options?: Readonly<Record<string, string>> }

const botChoice = (launch: BotLaunch | null | undefined): AgentChoice => ({
  ...launch?.options,
  ...(launch?.model && { model: launch.model })
})

export async function refuseBlockedBot({
  agent,
  launch
}: Pick<BotCreateParams, 'agent' | 'launch'>): Promise<void> {
  const refusal = agent && (await callerChoiceRefusal(agent, botChoice(launch)))
  if (refusal) {
    throw new InvalidArgumentError(refusal)
  }
}

export async function refuseBlockedBotUpdate(
  { setupEdit, ...updates }: Pick<BotUpdateParams['updates'], 'setupEdit' | 'agent' | 'launch'>,
  current: { agent: string; launch?: BotLaunch } | undefined
): Promise<void> {
  const agent = setupEdit?.agent ?? updates.agent ?? current?.agent
  if (!agent) {
    return
  }
  const picks = {
    ...botChoice(updates.launch),
    ...(setupEdit?.model && { model: setupEdit.model }),
    ...(setupEdit?.effort && { effort: setupEdit.effort })
  }
  const before = current?.agent === agent ? botChoice(current.launch) : {}
  const refusal = await callerPickRefusal(agent, changedPicks(before, picks))
  if (refusal) {
    throw new InvalidArgumentError(refusal)
  }
}

/** Only these count in a change: what is saved already may be blocked by now, and nobody can change all of it
 *  at once. */
const changedPicks = (before: AgentChoice, after: AgentChoice): AgentChoice =>
  Object.fromEntries(Object.entries(after).filter(([key, value]) => before[key] !== value))
