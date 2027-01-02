// Orca Team: keeps generated commit messages and pull request texts within the limits on models, effort levels
// and speeds. The app sends the model, and it can come from the server's or the project's settings as well.
import type { TuiAgent } from '#shared/agent-launch/catalog/tui-agent'
import type { Repo } from '#shared/repository/repo-types'
import { automationArgumentChoices } from '#shared/automations/launch/automation-launch-choices'
import { formatAgentTypeLabel } from '#shared/agent-status/presentation/agent-type-label'
import {
  getCommitMessageAgentSpec,
  getCommitMessageModel,
  isCustomAgentId
} from '#shared/source-control/ai/generation/commit-message-agent-spec'
import {
  resolveSourceControlAiForOperation,
  type ResolvedSourceControlAiGenerationParams,
  type SourceControlAiSettingsInput
} from '#shared/source-control/ai/source-control-ai-operation-resolution'
import type { SourceControlAiOperation } from '#shared/source-control/ai/settings/source-control-ai-settings-types'
import { ULTRACODE, type TeamAgentLimit } from '#shared/team/agent-limits'
import type { AgentChoice } from './agent-choice'
import { blockedWords } from './limit-words'
import { anyCallerLimit, callerLimit, replaceBlocked, settle } from './limits-in-force'

type Params = ResolvedSourceControlAiGenerationParams

export async function gitTextWithinLimits(
  sent: Params,
  server: {
    settings: SourceControlAiSettingsInput
    hostKey: string
    operation: SourceControlAiOperation
    repo: Repo | null | undefined
  }
): Promise<{ params: Params } | { error: string }> {
  if (!(await anyCallerLimit())) {
    return { params: sent }
  }
  const resolve = (repo: Repo | null): Params | undefined => {
    const resolved = resolveSourceControlAiForOperation({
      settings: server.settings,
      repo,
      operation: server.operation,
      discoveryHostKey: server.hostKey
    })
    return resolved.ok ? resolved.value.params : undefined
  }
  // Anyone can send a command or arguments, and members can save them for a project. They can name any model,
  // so only the server's own count, which are the admins'.
  const own = resolve(null)
  const saved = resolve(server.repo ?? null)
  const agent = sent.agentId
  if (isCustomAgentId(agent)) {
    const command = sent.customAgentCommand
    if (command === own?.customAgentCommand) {
      return { params: sent }
    }
    return {
      error:
        command === saved?.customAgentCommand
          ? "This project's settings use a command here that members of this team can't use. Pick an agent."
          : "Members of this team can't use a command of their own here. Pick an agent."
    }
  }
  const limit = await callerLimit(agent)
  if (!limit) {
    return { params: sent }
  }
  const same = saved?.agentId === agent ? saved : undefined
  const ours = own?.agentId === agent ? own.agentArgs?.trim() : undefined
  const args = sent.agentArgs?.trim()
  const command = server.settings.agentCmdOverrides?.[agent]?.trim()
  if (
    (args && args !== ours && args !== same?.agentArgs?.trim()) ||
    (sent.agentCommandOverride && sent.agentCommandOverride !== command)
  ) {
    return {
      error: `Members of this team can't add arguments or a command of their own to ${formatAgentTypeLabel(agent)} here.`
    }
  }
  const { agentArgs: _sent, ...rest } = sent
  const agentArgs = await argumentsWithin(agent, limit, args && ours)
  const params: Params = { ...rest, ...(agentArgs && { agentArgs }) }
  const choice = choiceOf(params)
  const settled = await settle(agent, limit, choice)
  const blocked = 'blocked' in settled ? settled.blocked : settled.slowed
  const allowed = { params: withChoice(params, limit, await replaceBlocked(agent, limit, choice)) }
  if (!blocked) {
    return allowed
  }
  // What the settings or Orca itself named isn't a pick, so an allowed one takes its place.
  const standard = getCommitMessageModel(agent, params.model)?.defaultThinkingLevel
  const picked =
    blocked.part === 'effort'
      ? params.thinkingLevel !== standard && params.thinkingLevel !== same?.thinkingLevel
      : !params.usesOrcaDefaultModel && params.model !== same?.model
  return picked ? { error: blockedWords(agent, limit, blocked) } : allowed
}

/** `args` unless they name something blocked. */
async function argumentsWithin(
  agent: TuiAgent,
  limit: TeamAgentLimit,
  args: string | undefined
): Promise<string> {
  const named = args ? argumentChoice(agent, args) : {}
  const settled = await settle(agent, limit, named)
  const keeps = Object.keys(named).length === 0 || ('choice' in settled && !settled.slowed)
  const kept = keeps ? args : undefined
  // Codex goes by its own settings otherwise, and those can name a fast one.
  const namesStandard = agent === 'codex' && limit.speeds && !(kept && named.serviceTier)
  return [kept, namesStandard && '-c service_tier=default'].filter(Boolean).join(' ')
}

/** What arguments name of what can be limited. */
function argumentChoice(agent: TuiAgent, args: string): AgentChoice {
  const { model, options } = automationArgumentChoices(agent, args).sourceChoices
  return Object.fromEntries(
    Object.entries({ ...options, model }).filter((entry): entry is [string, string] =>
      Boolean(LIMITED.includes(entry[0]) && entry[1])
    )
  )
}

const LIMITED = ['model', 'effort', ULTRACODE, 'serviceTier', 'fastMode']

const choiceOf = ({ model, thinkingLevel }: Params): AgentChoice => ({
  ...(model && { model }),
  ...(thinkingLevel && { effort: thinkingLevel })
})

function withChoice(
  params: Params,
  limit: TeamAgentLimit,
  { model = params.model, effort }: AgentChoice
): Params {
  const { thinkingLevel: _sent, usesOrcaDefaultModel, ...rest } = params
  const agent = params.agentId
  // Some agents take no level here, whatever their chats take.
  const levels =
    !isCustomAgentId(agent) &&
    (getCommitMessageAgentSpec(agent)?.modelSource === 'dynamic' ||
      getCommitMessageModel(agent, model)?.thinkingLevels)
  return {
    ...rest,
    model,
    ...((limit.models || limit.efforts) && { noOtherModel: true }),
    ...(effort && levels && { thinkingLevel: effort }),
    ...(usesOrcaDefaultModel && model === params.model && { usesOrcaDefaultModel })
  }
}
