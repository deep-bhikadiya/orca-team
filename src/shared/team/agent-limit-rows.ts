// Orca Team: what can be ticked where someone limits an agent, the same on desktop and phone.
import type { AgentSessionModelOption } from '../agent-session/options/model-catalog/agent-session-model-option'
import { claudeVersionedFamily } from '../agent-session/options/model-catalog/legacy-agent-models'
import { getAgentSessionOptionLaunchCatalog } from '../agent-session/options/agent-session-option-catalog'
import { orderEffortLevels } from '../agent-session/options/view/effort-level-order'
import { nativeChatModelDuplicateNameDetails } from '../native-chat/input/session-options/native-chat-model-duplicate-names'
import { isNotPicked, type TeamAgentLimit, type TeamLimitModel } from './agent-limits'
import { FAST, speedsOf } from './agent-speeds'

type ListedModel = Pick<
  AgentSessionModelOption,
  | 'id'
  | 'label'
  | 'description'
  | 'efforts'
  | 'effortsKnown'
  | 'chatEfforts'
  | 'serviceTiers'
  | 'supportsFastMode'
>

/** Some agents tell a model's levels only once it runs. Then these can be ticked, whether it has them or not. */
const USUAL_LEVELS = ['minimal', 'low', 'medium', 'high', 'xhigh', 'max']

/** `gone`: allowed, but the agent no longer lists it. Left ticked, it is allowed again once it is back.
 *  `newest`: a name without a version, such as Sonnet beside Sonnet 5.6, that moves on to each new one.
 *  `detail` tells it from another one with the same name. */
export type LimitRow = TeamLimitModel & { gone?: true; newest?: true; detail?: string }

export function limitModelRows(
  listed: readonly ListedModel[],
  limit: TeamAgentLimit | undefined
): LimitRow[] {
  const rows = withGone(
    listed.filter(({ id }) => !isNotPicked(id)).map(({ id, label }) => ({ id, label })),
    limit?.models ?? []
  )
  const about = new Map(listed.map(({ id, description }) => [id, description]))
  const details = nativeChatModelDuplicateNameDetails(
    rows.map(({ id, label }) => {
      const description = about.get(id)
      return { value: id, label, ...(description && { description }) }
    }),
    ({ label }) => label
  )
  const families = new Set(listed.map(({ id }) => claudeVersionedFamily(id)))
  return rows.map((row) => {
    const detail = details.get(row.id)
    return {
      ...row,
      ...(families.has(row.id) && { newest: true as const }),
      ...(detail && { detail })
    }
  })
}

/** Every level that any of the models has, weakest first. What chats offer beside the levels comes last. */
export function limitEffortRows(
  listed: readonly ListedModel[],
  limit: TeamAgentLimit | undefined
): LimitRow[] {
  const all = (pick: (model: ListedModel) => ListedModel['efforts'] | undefined) =>
    new Map(
      listed
        .flatMap((model) => pick(model) ?? [])
        .filter(({ value }) => !isNotPicked(value))
        .map((choice) => [choice.value, choice])
    )
  const named = all(({ efforts }) => efforts)
  const levels = listed.some(({ effortsKnown }) => effortsKnown === false)
    ? new Map([...USUAL_LEVELS.map((value) => [value, { value, label: value }] as const), ...named])
    : named
  const beside = [...all(({ chatEfforts }) => chatEfforts).values()].filter(
    ({ value }) => !levels.has(value)
  )
  return withGone(
    [...orderEffortLevels([...levels.values()]), ...beside].map(({ value, label }) => ({
      id: value,
      label
    })),
    (limit?.efforts ?? []).map((id) => ({ id, label: id }))
  )
}

/** Every speed besides the standard one that any of the models has. */
export function limitSpeedRows(
  agent: string,
  listed: readonly ListedModel[],
  limit: TeamAgentLimit | undefined
): LimitRow[] {
  const seed = getAgentSessionOptionLaunchCatalog(agent)?.unknownModelOptions ?? []
  // The agent's list can lack it for now, such as for an account that can't use it yet.
  const known = seed.some(({ id }) => id === 'fastMode' || id === 'serviceTier') ? [FAST] : []
  const speeds = new Map([...known, ...listed.flatMap(speedsOf)].map((speed) => [speed.id, speed]))
  return withGone([...speeds.values()], limit?.speeds ?? [])
}

function withGone(
  listed: readonly TeamLimitModel[],
  allowed: readonly TeamLimitModel[]
): LimitRow[] {
  const ids = new Set(listed.map(({ id }) => id))
  return [
    ...listed,
    ...allowed
      .filter(({ id }) => !ids.has(id))
      .map(({ id, label }) => ({ id, label: label || id, gone: true as const }))
  ]
}
