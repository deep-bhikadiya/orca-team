// Orca Team: the effort levels a member is offered while no model is chosen. With one, its own row says them.
import type { AgentSessionModelCatalogResult } from '../agent-session/agent-session-model-catalog-wire'
import type { CatalogOption } from '../agent-session/options/catalog-providers/agent-session-option-catalog-types'
import { ULTRACODE } from './agent-limits'

export function withinTeamEfforts(
  options: readonly CatalogOption[],
  { allowedEfforts }: Pick<AgentSessionModelCatalogResult, 'allowedEfforts'>
): CatalogOption[] {
  if (!allowedEfforts) {
    return [...options]
  }
  return options
    .filter(({ id }) => id !== ULTRACODE || allowedEfforts.includes(ULTRACODE))
    .map((option) => {
      if (option.id !== 'effort' || option.kind.type !== 'select') {
        return option
      }
      const choices = option.kind.choices.filter(({ value }) => allowedEfforts.includes(value))
      const { defaultValue } = option.kind
      return {
        ...option,
        kind: {
          ...option.kind,
          choices,
          defaultValue: allowedEfforts.includes(defaultValue) ? defaultValue : ''
        }
      }
    })
}
