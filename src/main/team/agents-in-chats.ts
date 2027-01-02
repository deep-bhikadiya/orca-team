// Orca Team: on a team server agents run in chats only, for everyone. The AI subscriptions are the team's, and a
// terminal is one person's own shell. One that somebody starts by typing is ended: see terminal-agents/.
import { AGENT_LAUNCH_SURFACE_UNAVAILABLE_CODE } from '#shared/agent-launch/contracts/agent-launch-surface'
import { OrchestrationError } from '../runtime/orchestration/orchestration-error'
import {
  extractAgentLaunchCommand,
  recognizeAgentLaunchCommand
} from '#shared/agent-launch/startup/agent-command-line-intent'
import { SETUP_AGENT_SEQUENCE_STARTUP_COMMAND_ENV } from '#shared/agent-launch/startup/setup-agent-sequencing'
import type { Automation } from '#shared/automations/automation-definition'
import { isTeamModeEnabled } from './is-team-mode'
import { isOrdinaryUse } from './terminal-agents/agent-programs'

export const ONLY_IN_CHATS = 'On this server, agents run in chats, not in terminals.'

export const agentsRunOnlyInChats = (): boolean => isTeamModeEnabled()

type TerminalStart = {
  command?: string
  /** A plain shell carries it too, once the agent that ran there has ended. */
  launchAgent?: string
  env?: Readonly<Record<string, string>>
}

const startsAgent = ({ command: first, launchAgent, env }: TerminalStart): boolean =>
  [first, env?.[SETUP_AGENT_SEQUENCE_STARTUP_COMMAND_ENV]].some((line) => {
    const command = extractAgentLaunchCommand(line ?? '').trim()
    if (!command || launchAgent) {
      return Boolean(command)
    }
    const agent = recognizeAgentLaunchCommand(command, { includeHeadlessOneShot: true })?.agent
    return Boolean(agent && !isOrdinaryUse(agent, command))
  })

/** Refuses a terminal that Orca would open with an agent in it, before anything is made for it. */
export function refuseAgentInTerminal(start: TerminalStart = {}): void {
  if (agentsRunOnlyInChats() && startsAgent(start)) {
    refuseTerminalAgents()
  }
}

/** The same for a call that only ever starts or resumes an agent. */
export function refuseTerminalAgents(): void {
  if (agentsRunOnlyInChats()) {
    throw new OrchestrationError(
      AGENT_LAUNCH_SURFACE_UNAVAILABLE_CODE,
      `${ONLY_IN_CHATS} Start a chat instead.`
    )
  }
}

/** Refuses a new workspace that would open with an agent in its first terminal. */
export function refuseAgentInNewWorkspace(create: {
  startupAgent?: string
  startupDraft?: string
  startup?: TerminalStart
}): void {
  if (create.startupAgent || create.startupDraft?.trim()) {
    refuseTerminalAgents()
  }
  refuseAgentInTerminal(create.startup)
}

/** An automation saved for a terminal runs as a chat here. */
export const automationOpensChat = ({ surface }: Pick<Automation, 'surface'>): boolean =>
  agentsRunOnlyInChats() || surface === 'chat'
