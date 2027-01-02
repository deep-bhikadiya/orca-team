// Orca Team: offers members only the models, effort levels and speeds they may use. Every app asks the server for these
// lists and for the saved choices it starts on, so older apps get the shorter lists as well.
import type { AgentSessionModelCatalogResult } from '#shared/agent-session/agent-session-model-catalog-wire'
import type { AgentSessionModelOption } from '#shared/agent-session/options/model-catalog/agent-session-model-option'
import type { AgentSessionOptionsResult } from '#shared/agent-session/options/protocol/agent-session-options-result'
import type {
  CommitMessageAgentCapability,
  CommitMessageModelCapability
} from '#shared/source-control/ai/generation/commit-message-agent-spec'
import type { PersistedNativeChatSessionOptions } from '#shared/native-chat/input/native-chat-session-options'
import type { AgentLaunchChoices } from '#shared/agent-launch/choices/agent-launch-choices'
import { limitOf, type TeamAgentLimit, type TeamAgentLimits } from '#shared/team/agent-limits'
import { requireStructuredHost } from '../../bots/hosts/bot-structured-host'
import type { RpcContext, RpcMethod, RpcStreamingMethod } from '../../runtime/rpc/core'
import { activeTeamDirectory } from '../authz/team-directory'
import {
  allowedModels,
  blockedPick,
  builtInModels,
  withoutBlocked,
  type AgentChoice
} from './agent-choice'
import { isCallerLimited } from './limited-people'
import { modelsOf, replaceBlocked } from './limits-in-force'

type Row = Record<string, unknown>

/** What a member gets in place of `result`. */
type Narrow<T = never> = (
  result: T,
  limits: TeamAgentLimits,
  params: Row,
  runtime: RpcContext['runtime']
) => unknown

const NARROWED: Readonly<Record<string, Narrow>> = {
  'agentSession.modelCatalog': narrowCatalog,
  'preflight.agentModels': narrowCatalog,
  'agentSession.options': narrowOptions,
  'agentSession.createSupport': narrowSeeds,
  'git.discoverCommitMessageModels': narrowTextModels,
  'settings.get': narrowSettings,
  'settings.getAgentLaunch': narrowSettings
}

/** For a member's call. Limits are read as it runs: they can change while the app stays open. */
export function withAllowedChoices<M extends RpcMethod | RpcStreamingMethod>(method: M): M {
  const narrow = Object.hasOwn(NARROWED, method.name) ? NARROWED[method.name] : undefined
  if (!narrow) {
    return method
  }
  const handler: RpcMethod['handler'] = async (params, context) => {
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: none of these streams.
    const result: unknown = await (method as RpcMethod).handler(params, context)
    const directory = activeTeamDirectory()
    // A bot's commands come here too, and the bot of an admin isn't limited.
    const limits = directory && isCallerLimited(directory) ? directory.agentLimits : {}
    return Object.keys(limits).length > 0
      ? // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: each is listed under the method whose answer it takes.
        narrow(result as never, limits, (params ?? {}) as Row, context.runtime)
      : result
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only the handler is replaced, with one of the same signature.
  return { ...method, handler } as M
}

const agentIn = (params: Row, key = 'agent'): string => String(params[key] ?? '')

function narrowCatalog(
  listed: AgentSessionModelCatalogResult,
  limits: TeamAgentLimits,
  params: Row
): AgentSessionModelCatalogResult {
  const agent = agentIn(params)
  const limit = limitOf(limits, agent)
  if (!limit) {
    return listed
  }
  const result = {
    ...listed,
    ...(limit.efforts && { allowedEfforts: limit.efforts }),
    ...(limit.speeds && { allowedSpeeds: limit.speeds.map(({ id }) => id) })
  }
  if (result.origin !== 'unknown' && result.models.length > 0) {
    return { ...result, models: allowedModels(limit, result.models) }
  }
  // Without a list, apps show the one they were built with.
  const models = allowedModels(limit, builtInModels(agent))
  return models.length > 0 ? { ...result, origin: 'probe', models, fetchedAt: Date.now() } : result
}

async function narrowOptions(
  result: AgentSessionOptionsResult,
  limits: TeamAgentLimits,
  params: Row,
  runtime: RpcContext['runtime']
): Promise<AgentSessionOptionsResult> {
  const host = await requireStructuredHost(runtime)
  const agent = host.reads.sessionAgent(agentIn(params, 'sessionId'))
  const limit = agent && limitOf(limits, agent)
  if (!limit) {
    return result
  }
  // For older apps: stands for a model that the agent didn't name.
  const unnamed = result.models.filter(({ id }) => !id)
  const listed = result.models.filter(({ id }) => id)
  const models = listed.length > 0 ? allowedModels(limit, listed) : []
  const ids = new Set(models.map(({ id }) => id))
  const { serviceTier, fastMode } = result.current
  // What a member writes runs at the standard speed then.
  const isSlowed = blockedPick(
    agent,
    { speeds: limit.speeds },
    { ...(serviceTier && { serviceTier }), ...(fastMode && { fastMode: 'true' }) },
    listed
  )
  return {
    ...result,
    ...(isSlowed && {
      current: {
        ...result.current,
        ...(serviceTier && { serviceTier: 'default' }),
        ...(fastMode && { fastMode: false })
      }
    }),
    models: [...unnamed, ...models],
    ...(result.listedModelIds && {
      listedModelIds: result.listedModelIds.filter((id) => ids.has(id))
    })
  }
}

async function narrowSeeds<T extends { seedOptions?: Record<string, string> }>(
  result: T,
  limits: TeamAgentLimits,
  params: Row
): Promise<T> {
  const agent = agentIn(params)
  const limit = limitOf(limits, agent)
  return limit && result.seedOptions
    ? { ...result, seedOptions: await replaceBlocked(agent, limit, result.seedOptions) }
    : result
}

type TextModels =
  | (Pick<CommitMessageAgentCapability, 'models' | 'defaultModelId'> & {
      success: true
      capability: CommitMessageAgentCapability
    })
  | { success: false }

async function narrowTextModels(
  result: TextModels,
  limits: TeamAgentLimits,
  params: Row
): Promise<TextModels> {
  const agent = agentIn(params, 'agentId')
  const limit = limitOf(limits, agent)
  if (!limit || !result.success) {
    return result
  }
  const listed = await modelsOf(agent)
  const atAllowedSpeed = ({ id }: CommitMessageModelCapability): boolean =>
    !blockedPick(agent, { speeds: limit.speeds }, { model: id }, listed)
  const models = allowedTextModels(
    limit,
    result.models.filter(atAllowedSpeed),
    result.defaultModelId
  )
  const builtIn = allowedTextModels(
    limit,
    result.capability.models.filter(atAllowedSpeed),
    result.capability.defaultModelId
  )
  const defaultOf = (rows: readonly CommitMessageModelCapability[], id: string): string =>
    rows.some((row) => row.id === id) ? id : (rows[0]?.id ?? id)
  return {
    ...result,
    models,
    defaultModelId: defaultOf(models, result.defaultModelId),
    capability: {
      ...result.capability,
      models: builtIn,
      defaultModelId: defaultOf(builtIn, result.capability.defaultModelId)
    }
  }
}

function allowedTextModels(
  limit: TeamAgentLimit,
  models: readonly CommitMessageModelCapability[],
  defaultModelId: string
): CommitMessageModelCapability[] {
  const byId = new Map(models.map((model) => [model.id, model]))
  const rows = models.map((model): AgentSessionModelOption => ({
    id: model.id,
    label: model.label,
    isDefault: model.isDefault ?? model.id === defaultModelId,
    efforts: (model.thinkingLevels ?? []).map(({ id, label }) => ({ value: id, label })),
    ...(model.defaultThinkingLevel && { defaultEffort: model.defaultThinkingLevel })
  }))
  return allowedModels(limit, rows).map(({ id, label, isDefault, efforts, defaultEffort }) => {
    const {
      thinkingLevels,
      defaultThinkingLevel: _standard,
      ...model
    } = byId.get(id) ?? { id, label }
    return {
      ...model,
      ...(model.isDefault !== undefined && { isDefault }),
      ...(thinkingLevels && {
        thinkingLevels: efforts.map(({ value, label: name }) => ({ id: value, label: name }))
      }),
      ...(defaultEffort && { defaultThinkingLevel: defaultEffort })
    }
  })
}

type SavedChoices = {
  agentLaunchChoices?: AgentLaunchChoices
  nativeChatSessionOptions?: PersistedNativeChatSessionOptions
}

/** What apps start on where nobody picks. Without it they name the default of the list above. */
async function narrowSettings<T extends { settings: SavedChoices }>(
  result: T,
  limits: TeamAgentLimits
): Promise<T> {
  const { agentLaunchChoices, nativeChatSessionOptions } = result.settings
  const launch = await narrowEach(
    agentLaunchChoices,
    limits,
    ({ model, options, ...saved }, left) => {
      const { model: kept, ...others } = left({ ...options, ...(model && { model }) })
      return { ...saved, ...(kept && { model: kept }), ...(options && { options: others }) }
    }
  )
  const chats = await narrowEach(nativeChatSessionOptions, limits, (saved, left) => {
    const { model: _blocked, interactive, interactiveByAccount, ...others } = saved
    return {
      ...others,
      ...leftOfSaved(saved, left),
      ...(interactive && { interactive: leftOfSaved(interactive, left) }),
      ...(interactiveByAccount && {
        interactiveByAccount: Object.fromEntries(
          Object.entries(interactiveByAccount).map(([account, picks]) => [
            account,
            leftOfSaved(picks, left)
          ])
        )
      })
    }
  })
  return {
    ...result,
    settings: {
      ...result.settings,
      ...(launch && { agentLaunchChoices: launch }),
      ...(chats && { nativeChatSessionOptions: chats })
    }
  }
}

type Left = (choice: AgentChoice) => AgentChoice

async function narrowEach<T extends object>(
  byAgent: Partial<Record<string, T>> | undefined,
  limits: TeamAgentLimits,
  narrow: (saved: T, left: Left) => T
): Promise<Record<string, T | undefined> | undefined> {
  return (
    byAgent &&
    Object.fromEntries(
      await Promise.all(
        Object.entries(byAgent).map(async ([agent, saved]) => {
          const limit = limitOf(limits, agent)
          if (!saved || !limit) {
            return [agent, saved] as const
          }
          const models = await modelsOf(agent)
          const left: Left = (choice) => withoutBlocked(agent, limit, choice, models)
          return [agent, narrow(saved, left)] as const
        })
      )
    )
  )
}

type Saved = NonNullable<PersistedNativeChatSessionOptions[string]>

function leftOfSaved(
  { model, valuesByModel }: Pick<Saved, 'model' | 'valuesByModel'>,
  left: Left
): Pick<Saved, 'model' | 'valuesByModel'> {
  return {
    ...(model && left({ model })),
    ...(valuesByModel && {
      valuesByModel: Object.fromEntries(
        Object.entries(valuesByModel).map(([id, values]) => [
          id,
          Object.fromEntries(
            Object.entries(values).filter(
              ([key, value]) => Object.keys(left({ [key]: String(value) })).length > 0
            )
          )
        ])
      )
    })
  }
}
