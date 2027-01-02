// Orca Team: whether an agent may run on what was picked for it, and what it runs on where nothing was. An
// agent left without a pick runs on its own default or its project's, so an allowed one is always named.
import type { AgentSessionModelOption } from '#shared/agent-session/options/model-catalog/agent-session-model-option'
import { getAgentSessionOptionLaunchCatalog } from '#shared/agent-session/options/agent-session-option-catalog'
import { hasWindowSuffix } from '#shared/agent-session/options/model-catalog/model-id-label'
import {
  orderEffortLevels,
  strongestEffortLevelUpTo
} from '#shared/agent-session/options/view/effort-level-order'
import {
  isNotPicked,
  ULTRACODE,
  type TeamAgentLimit,
  type TeamLimitModel
} from '#shared/team/agent-limits'
import { FAST, speedIdOf, speedsOf } from '#shared/team/agent-speeds'
import { matchListedModel } from '../../native-chat/agent-model-catalog/listed-model-match'

export type AgentModel = Pick<
  AgentSessionModelOption,
  | 'id'
  | 'label'
  | 'isDefault'
  | 'resolvedModel'
  | 'efforts'
  | 'effortsKnown'
  | 'defaultEffort'
  | 'declaredDefaultEffort'
  | 'serviceTiers'
  | 'supportsFastMode'
  | 'defaultFastMode'
>

/** As chats save it. What isn't about the model, the effort or the speed passes through. */
export type AgentChoice = Readonly<Record<string, string>>

export type BlockedChoice =
  | { part: 'model'; name: string }
  | { part: 'effort'; name: string }
  /** Allowed, but it has none of the allowed levels. */
  | { part: 'levels'; name: string }
  | { part: 'speed'; name: string }

/** `slowed` is a speed that was picked though it is blocked. */
export type Settled = { choice: AgentChoice; slowed?: BlockedChoice } | { blocked: BlockedChoice }

const named = (value: string): string => value.trim().toLowerCase()

/** `takes` says which options the agent's chats know, so none gets one that would be refused. */
export function settleChoice(
  agent: string,
  limit: TeamAgentLimit,
  choice: AgentChoice,
  models: readonly AgentModel[],
  takes: (key: string) => boolean
): Settled {
  const model = isNotPicked(choice.model)
    ? modelToUse(limit, models)
    : allowedModel(agent, limit, choice.model ?? '', models)
  if (!model) {
    return { blocked: { part: 'model', name: nameOf(choice.model ?? '', models) } }
  }
  const level = settleLevel(
    limit,
    { ...choice, ...(model.id && { model: model.id }) },
    model,
    takes
  )
  return 'blocked' in level ? level : settleSpeed(agent, limit, level.choice, model, models, takes)
}

function settleLevel(
  limit: TeamAgentLimit,
  choice: AgentChoice,
  model: Model,
  takes: (key: string) => boolean
): Settled {
  const efforts = limit.efforts && new Set(limit.efforts.map(named))
  // Claude's chats can also name ultracode as a level.
  const ultracodeLevel = named(choice.effort ?? '') === ULTRACODE
  const ultracode = ultracodeLevel || choice.ultracode === 'true'
  if (ultracode && efforts && !efforts.has(ULTRACODE)) {
    return { blocked: { part: 'effort', name: ULTRACODE } }
  }
  if (!efforts || ultracodeLevel) {
    return { choice }
  }
  const settled: Record<string, string> = { ...choice }
  const { row } = model
  const level = (isNotPicked(choice.effort) ? undefined : choice.effort) ?? model.effort
  if (row && hasNoLevels(row)) {
    delete settled.effort
  } else if (level && (!hasLevels(row) || levelsOf(row).includes(named(level)))) {
    if (!efforts.has(named(level))) {
      return { blocked: { part: 'effort', name: level } }
    }
  } else if (takes('effort')) {
    // Also for a level that the model doesn't have: its agent would replace it, and not always by an allowed one.
    const effort = levelToUse(row, efforts)
    if (!effort) {
      return { blocked: { part: 'levels', name: row?.label ?? model.id ?? '' } }
    }
    settled.effort = effort
  }
  if (!ultracode && !efforts.has(ULTRACODE) && takes(ULTRACODE)) {
    settled.ultracode = 'false'
  }
  return { choice: settled }
}

/** A blocked one is replaced and not refused: the answers stay the same. Where nobody picked one, the standard one
 *  is named, or an agent would run at what its own settings say. */
function settleSpeed(
  agent: string,
  limit: TeamAgentLimit,
  choice: AgentChoice,
  { id, row, fast }: Model,
  models: readonly AgentModel[],
  takes: (key: string) => boolean
): { choice: AgentChoice; slowed?: BlockedChoice } {
  const speeds = allowedSpeeds(limit)
  if (!speeds) {
    return { choice }
  }
  // Codex gets `fastMode` from older apps, and goes by the tier where it has both.
  const tier = takes('serviceTier') ? choice.serviceTier : undefined
  const speed = speedPicked({ fastMode: choice.fastMode, serviceTier: tier }, models, fast)
  // Without a name it can also be another model that runs, such as one from the project's settings.
  const listed =
    id && row && (row.serviceTiers ?? row.supportsFastMode) !== undefined
      ? speedsOf(row).map((one) => one.id)
      : undefined
  const isListed = (one: string): boolean => listed?.includes(one) !== false
  if (speed === null || (speed && speeds.has(speed.id) && (fast || isListed(speed.id)))) {
    return { choice }
  }
  const settled: Record<string, string> = { ...choice }
  if (fast && choice.model) {
    settled.model = withoutFastName(agent, choice.model)
  }
  if (takes('serviceTier')) {
    const ownDefault =
      !speed && row?.defaultFastMode && speeds.has(FAST.id)
        ? row.serviceTiers?.find((listedTier) => speedIdOf(listedTier) === FAST.id)
        : undefined
    settled.serviceTier = ownDefault?.value ?? 'default'
  } else if (takes('fastMode') && !speeds.has(FAST.id) && (speed || isListed(FAST.id))) {
    settled.fastMode = 'false'
  }
  return speed && !speeds.has(speed.id)
    ? { choice: settled, slowed: { part: 'speed', name: speed.label } }
    : { choice: settled }
}

const allowedSpeeds = ({ speeds }: TeamAgentLimit): ReadonlySet<string> | undefined =>
  speeds && new Set(speeds.map(({ id }) => named(id)))

/** Null for the standard one; undefined where nothing says it. `fast`: the model's name does. */
function speedPicked(
  { serviceTier, fastMode }: { serviceTier?: string; fastMode?: string },
  models: readonly AgentModel[],
  fast = false
): TeamLimitModel | null | undefined {
  if (serviceTier?.trim()) {
    const tier = models
      .flatMap(({ serviceTiers }) => serviceTiers ?? [])
      .find(({ value }) => value === serviceTier) ?? { value: serviceTier, label: serviceTier }
    return isNotPicked(serviceTier) ? null : { id: speedIdOf(tier), label: tier.label }
  }
  if (fastMode) {
    return fastMode === 'true' ? FAST : null
  }
  return fast ? FAST : undefined
}

/** What of `picks` is blocked, each looked at by itself: for a change, where the other half stays as it was. */
export function blockedPick(
  agent: string,
  limit: TeamAgentLimit,
  picks: AgentChoice,
  models: readonly AgentModel[]
): BlockedChoice | undefined {
  const model = isNotPicked(picks.model)
    ? undefined
    : allowedModel(agent, limit, picks.model ?? '', models)
  if (model === null) {
    return { part: 'model', name: nameOf(picks.model ?? '', models) }
  }
  const picked = isNotPicked(picks.effort) ? model?.effort : picks.effort
  const level = picks.ultracode === 'true' ? ULTRACODE : picked
  if (level && limit.efforts && !limit.efforts.map(named).includes(named(level))) {
    return { part: 'effort', name: level }
  }
  const speeds = allowedSpeeds(limit)
  const { serviceTier, fastMode } = picks
  const speed = [
    speedPicked({ serviceTier }, models),
    speedPicked({ fastMode }, models, model?.fast)
  ].find((one) => one && speeds && !speeds.has(one.id))
  return speed ? { part: 'speed', name: speed.label } : undefined
}

/** `effort` and `fast` are what its name says besides the model. */
type Model = { id?: string; row?: AgentModel; effort?: string; fast?: boolean }

function allowedModel(
  agent: string,
  limit: TeamAgentLimit,
  model: string,
  models: readonly AgentModel[]
): Model | null {
  const allowed = limit.models && new Set(limit.models.map(({ id }) => named(id)))
  const listed = listedModel(agent, model, models, allowed)
  const says = {
    row: listed?.row,
    effort: listed?.effort,
    fast: listed ? listed.fast : model !== withoutFastName(agent, model)
  }
  if (!allowed) {
    return { id: model, ...says }
  }
  return allowed.has(named(model)) || (listed && allowed.has(named(listed.row.id)))
    ? { id: listed?.runs ?? model, ...says }
    : null
}

/** Cursor's command has no option for the speed: `gpt-5.5-high-fast` says it. */
const withoutFastName = (agent: string, model: string): string =>
  agent === 'cursor' ? model.replace(/-fast$/i, '') : model

const usableModels = <T extends AgentModel>(
  { models: allowed, efforts }: TeamAgentLimit,
  models: readonly T[]
): T[] => {
  const ids = allowed && new Set(allowed.map(({ id }) => named(id)))
  const levels = efforts && new Set(efforts.map(named))
  return models.filter(
    (row) =>
      (!ids || ids.has(named(row.id))) &&
      (!levels || !hasLevels(row) || levelsOf(row).some((level) => levels.has(level)))
  )
}

/** An allowed one that has an allowed level, the agent's own default first. Without limits on models the
 *  agent's default is left to the agent. */
function modelToUse(limit: TeamAgentLimit, models: readonly AgentModel[]): Model {
  const allowed = limit.models
  const usable = usableModels(limit, models)
  const standard = usable.find(({ isDefault }) => isDefault)
  if (!allowed && (standard || !models.some(({ isDefault }) => isDefault))) {
    return { row: standard }
  }
  const row = standard ?? usable[0]
  return { id: row?.id ?? limit.models?.[0]?.id, row }
}

/** The listed model that a name stands for, an allowed one first. Never one that only looks like it. */
function listedModel(
  agent: string,
  model: string,
  models: readonly AgentModel[],
  allowed: ReadonlySet<string> | undefined
): { row: AgentModel; effort?: string; fast?: boolean; runs?: string } | undefined {
  const wanted = named(model)
  const exact = models.find(({ id }) => named(id) === wanted)
  const isAllowed = ({ id }: AgentModel): boolean => !allowed || allowed.has(named(id))
  if (exact && (agent !== 'claude' || isAllowed(exact))) {
    return { row: exact }
  }
  if (agent !== 'claude') {
    const match = matchListedModel(agent, model, models)
    return match
      ? { row: match.row, effort: match.impliedEffort, fast: match.impliedFastMode }
      : undefined
  }
  const sameWindow = models.filter(({ id }) => hasWindowSuffix(id) === hasWindowSuffix(wanted))
  // Claude names one model in several ways: `sonnet` is also in the list as the Sonnet that it runs.
  const running = exact ? runningModel(exact) : wanted
  const same = sameWindow.filter((listed) => runningModel(listed) === running)
  if (same.length > 0) {
    return { row: same.find(isAllowed) ?? same[0] }
  }
  // `opus` runs the newest Opus, which may be one that nobody allowed yet. So the allowed one is named instead.
  const family = `claude-${wanted.replace(/\[[^\]]*\]$/, '')}-`
  const row = sameWindow.find((listed) => named(listed.id).startsWith(family) && isAllowed(listed))
  return row && { row, runs: row.id }
}

/** `opusplan` runs another model while it plans, so it is only ever itself. */
const runningModel = ({ id, resolvedModel }: AgentModel): string =>
  named((id !== 'opusplan' && resolvedModel) || id)

const levelsOf = (row: AgentModel | undefined): string[] =>
  (row?.efforts ?? []).filter(({ value }) => !isNotPicked(value)).map(({ value }) => named(value))

const hasLevels = (row: AgentModel | undefined): boolean => levelsOf(row).length > 0

const hasNoLevels = (row: AgentModel): boolean => !hasLevels(row) && row.effortsKnown !== false

/** The model's own default if it is allowed, else the nearest one below it, else the lowest. */
function levelToUse(row: AgentModel | undefined, efforts: ReadonlySet<string>): string | undefined {
  const levels = (hasLevels(row) ? levelsOf(row) : [...efforts]).filter(
    (level) => efforts.has(level) && level !== ULTRACODE
  )
  const standard = row?.declaredDefaultEffort ?? row?.defaultEffort
  const level =
    strongestEffortLevelUpTo(levels, isNotPicked(standard ?? undefined) ? 'high' : standard!) ??
    orderEffortLevels(levels.map((value) => ({ value })))[0]?.value
  return row?.efforts.find(({ value }) => named(value) === level)?.value ?? level
}

/** What members see of a list. Its default is what an agent runs on where nobody picks. */
export function allowedModels(
  limit: TeamAgentLimit,
  models: readonly AgentSessionModelOption[]
): AgentSessionModelOption[] {
  const efforts = limit.efforts && new Set(limit.efforts.map(named))
  const standard = modelToUse(limit, models).row
  const levels = <T extends { value: string }>(choices: readonly T[]): T[] =>
    choices.filter(({ value }) => !efforts || efforts.has(named(value)))
  const speeds = allowedSpeeds(limit)
  const shows = (speed: string): boolean => !speeds || speeds.has(speed)
  const shown = usableModels(limit, models).map((row) => {
    const { chatEfforts, ultracodeAtAnyLevel, defaultEffort, declaredDefaultEffort, ...rest } = row
    const beside = levels(chatEfforts ?? [])
    const level = efforts && hasLevels(row) ? levelToUse(row, efforts) : undefined
    return {
      ...rest,
      ...(row.serviceTiers && {
        serviceTiers: row.serviceTiers.filter((tier) => shows(speedIdOf(tier)))
      }),
      ...(row.supportsFastMode && { supportsFastMode: shows(FAST.id) }),
      ...(row.defaultFastMode && { defaultFastMode: shows(FAST.id) }),
      isDefault: row === standard,
      efforts: levels(row.efforts),
      ...(beside.length > 0 && { chatEfforts: beside }),
      ...(ultracodeAtAnyLevel && (!efforts || efforts.has(ULTRACODE)) && { ultracodeAtAnyLevel }),
      ...((level ?? defaultEffort) && { defaultEffort: level ?? defaultEffort }),
      ...(declaredDefaultEffort !== undefined && {
        declaredDefaultEffort: level ?? declaredDefaultEffort
      })
    }
  })
  return shown.length > 0 || !limit.models
    ? shown
    : limit.models.map(({ id, label }, index) => ({
        id,
        label: label || id,
        isDefault: index === 0,
        efforts: []
      }))
}

/** What is left of a saved choice. */
export function withoutBlocked(
  agent: string,
  limit: TeamAgentLimit,
  choice: AgentChoice,
  models: readonly AgentModel[]
): AgentChoice {
  return Object.fromEntries(
    Object.entries(choice).filter(
      ([key, value]) => !blockedPick(agent, limit, { [key]: value }, models)
    )
  )
}

const nameOf = (model: string, models: readonly AgentModel[]): string =>
  models.find(({ id }) => named(id) === named(model))?.label ?? model

/** What Orca itself knows of an agent's models, for one whose own list isn't saved yet. */
export function builtInModels(agent: string): AgentModel[] {
  return (getAgentSessionOptionLaunchCatalog(agent)?.models ?? []).map((model) => {
    const effort = model.options.find(({ id }) => id === 'effort')?.kind
    return {
      id: model.id,
      label: model.label,
      isDefault: model.isDefault === true,
      resolvedModel: model.resolvedModel,
      ...(model.effortsKnown === false ? { effortsKnown: false as const } : {}),
      efforts: effort?.type === 'select' ? effort.choices : [],
      ...(effort?.type === 'select' ? { defaultEffort: effort.defaultValue } : {}),
      // Codex's tiers are only in its own list.
      ...(agent !== 'codex' && {
        supportsFastMode: model.options.some(({ id }) => id === 'fastMode')
      })
    }
  })
}
