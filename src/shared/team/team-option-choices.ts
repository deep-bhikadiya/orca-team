// Orca Team: the effort levels and speeds a member is offered while no model is chosen. With one, its own row
// says them.
import type { AgentSessionModelCatalogResult } from '../agent-session/agent-session-model-catalog-wire'
import type { CatalogOption } from '../agent-session/options/catalog-providers/agent-session-option-catalog-types'
import { isNotPicked, ULTRACODE } from './agent-limits'
import { FAST, speedIdOf } from './agent-speeds'

type Allowed = Pick<AgentSessionModelCatalogResult, 'allowedEfforts' | 'allowedSpeeds'>

export function withinTeamChoices(
  options: readonly CatalogOption[],
  { allowedEfforts, allowedSpeeds }: Allowed
): CatalogOption[] {
  return options
    .filter(
      ({ id }) =>
        (id !== ULTRACODE || !allowedEfforts || allowedEfforts.includes(ULTRACODE)) &&
        (id !== 'fastMode' || !allowedSpeeds || allowedSpeeds.includes(FAST.id))
    )
    .map((option) => {
      if (allowedEfforts && option.id === 'effort') {
        return only(option, ({ value }) => allowedEfforts.includes(value))
      }
      if (allowedSpeeds && option.id === 'serviceTier') {
        return only(
          option,
          (tier) => isNotPicked(tier.value) || allowedSpeeds.includes(speedIdOf(tier))
        )
      }
      return option
    })
}

function only(
  option: CatalogOption,
  isAllowed: (choice: { value: string; label: string }) => boolean
): CatalogOption {
  if (option.kind.type !== 'select') {
    return option
  }
  const choices = option.kind.choices.filter(isAllowed)
  const { defaultValue } = option.kind
  return {
    ...option,
    kind: {
      ...option.kind,
      choices,
      defaultValue: choices.some(({ value }) => value === defaultValue) ? defaultValue : ''
    }
  }
}
