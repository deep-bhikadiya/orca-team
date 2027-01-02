// Orca Team: why a model, an effort level or a speed is refused, and what can be picked instead.
import { formatAgentTypeLabel } from '#shared/agent-status/presentation/agent-type-label'
import {
  nativeChatSessionChoiceLabel,
  sayNativeChatSessionOptionEnglish
} from '#shared/native-chat/input/session-options/native-chat-session-option-labels'
import type { TeamAgentLimit } from '#shared/team/agent-limits'
import type { BlockedChoice } from './agent-choice'

const LISTED = 5

/** A whole sentence or two, for a refusal that stands on its own. */
export function blockedWords(agent: string, limit: TeamAgentLimit, blocked: BlockedChoice): string {
  const pick = (names: readonly string[], other: string): string =>
    names.length > 0 && names.length <= LISTED ? `Pick ${either(names)}.` : `Pick another ${other}.`
  const models = pick(limit.models?.map(({ id, label }) => label || id) ?? [], 'model')
  const name = formatAgentTypeLabel(agent)
  switch (blocked.part) {
    case 'model':
      return `Members of this team can't use ${blocked.name} in ${name}. ${models}`
    case 'effort':
      return `Members of this team can't use the effort level ${levelName(blocked.name)} in ${name}. ${pick((limit.efforts ?? []).map(levelName), 'effort level')}`
    case 'levels':
      return `Members of this team can't use ${blocked.name || 'this model'} in ${name}: it has none of the effort levels they can use. ${models}`
    case 'speed':
      return `Members of this team can't use ${blocked.name} in ${name}. ${pick(['Standard', ...(limit.speeds ?? []).map(({ id, label }) => label || id)], 'speed')}`
  }
}

/** The same inside a sentence that ends by itself: "Claude didn't accept this message: ...". */
export function blockedDetail(
  agent: string,
  limit: TeamAgentLimit,
  blocked: BlockedChoice
): string {
  const words = blockedWords(agent, limit, blocked).replace(/\.$/, ' and send it again')
  return words.charAt(0).toLowerCase() + words.slice(1)
}

/** As in the picker. */
const levelName = (level: string): string =>
  nativeChatSessionChoiceLabel(
    { value: level.toLowerCase(), label: level },
    sayNativeChatSessionOptionEnglish,
    'effort'
  )

const either = (names: readonly string[]): string =>
  names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} or ${names.at(-1)}`
