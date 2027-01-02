// Orca Team: a limit while someone changes it, before it is saved.
import type { LimitRow } from './agent-limit-rows'
import { ULTRACODE, type TeamAgentLimit } from './agent-limits'

/** These rows, as a limit keeps them. */
export const limitModelsOf = (rows: readonly LimitRow[]): TeamAgentLimit['models'] =>
  rows.map(({ id, label }) => ({ id, label }))

export const limitEffortsOf = (rows: readonly LimitRow[]): TeamAgentLimit['efforts'] =>
  rows.map(({ id }) => id)

const sameIds = (a: readonly string[] | undefined, b: readonly string[] | undefined): boolean => {
  const inB = new Set(b)
  return a?.length === b?.length && (a ?? []).every((id) => inB.has(id))
}

const modelIds = (limit: TeamAgentLimit | undefined): string[] | undefined =>
  limit?.models?.map(({ id }) => id)

export const allowsTheSame = (
  a: TeamAgentLimit | undefined,
  b: TeamAgentLimit | undefined
): boolean => sameIds(modelIds(a), modelIds(b)) && sameIds(a?.efforts, b?.efforts)

/** Why the server would refuse it; each names the words that say so. */
export function limitProblem({
  models,
  efforts
}: TeamAgentLimit): 'needsModel' | 'needsEffort' | 'onlyUltracode' | null {
  if (models?.length === 0) {
    return 'needsModel'
  }
  if (efforts?.length === 0) {
    return 'needsEffort'
  }
  return efforts?.every((level) => level === ULTRACODE) ? 'onlyUltracode' : null
}
