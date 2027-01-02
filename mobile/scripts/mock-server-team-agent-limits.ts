// Orca Team: the models that the mock team server lists for each agent, and which limits it refuses.
import type { AgentSessionModelOption } from '../../src/shared/agent-session/options/model-catalog/agent-session-model-option'
import { ULTRACODE, type TeamAgentLimit } from '../../src/shared/team/agent-limits'

type Levels = AgentSessionModelOption['efforts']

const LEVELS = { low: 'Low', medium: 'Medium', high: 'High', xhigh: 'Extra high', max: 'Max' }

const levels = (...values: (keyof typeof LEVELS)[]): Levels =>
  values.map((value) => ({ value, label: LEVELS[value] }))

const model = (
  id: string,
  label: string,
  efforts: Levels = [],
  isDefault = false
): AgentSessionModelOption => ({ id, label, isDefault, efforts })

const claudeLevels = levels('low', 'medium', 'high', 'xhigh', 'max')
const LABS = ['anthropic', 'google', 'openai', 'qwen', 'mistral', 'deepseek']

const TIERS = [
  { value: 'priority', label: 'Fast' },
  { value: 'ultrafast', label: 'Ultrafast' }
]

const MODELS: Record<string, AgentSessionModelOption[]> = {
  claude: [
    {
      ...model('opus', 'Opus', claudeLevels, true),
      supportsFastMode: true,
      chatEfforts: [...claudeLevels, { value: ULTRACODE, label: 'Ultracode' }]
    },
    model('sonnet', 'Sonnet', levels('low', 'medium', 'high', 'max')),
    model('haiku', 'Haiku')
  ],
  codex: [
    {
      ...model('gpt-5.5', 'GPT-5.5', levels('low', 'medium', 'high', 'xhigh'), true),
      serviceTiers: TIERS
    },
    model('gpt-5.4', 'GPT-5.4', levels('low', 'medium', 'high', 'xhigh')),
    model('gpt-5.4-mini', 'GPT-5.4 Mini', levels('low', 'medium', 'high'))
  ],
  // An OpenRouter key lists hundreds.
  opencode: LABS.flatMap((lab) =>
    Array.from({ length: 50 }, (_, index) =>
      model(`openrouter/${lab}/model-${index + 1}`, `${lab}/model-${index + 1}`)
    )
  )
}

/** Gemini isn't signed in there, so nothing is known of its models. */
export const mockAgentModels = (agent: string) =>
  MODELS[agent] ? { origin: 'probe', models: MODELS[agent], fetchedAt: 1 } : { origin: 'unknown' }

/** As the server does, so that nobody is left with nothing to use. */
export function refusedAgentLimit(limit: TeamAgentLimit | null): string | null {
  return limit?.models?.length === 0 || limit?.efforts?.every((level) => level === ULTRACODE)
    ? 'Too small: expected array to have >=1 items'
    : null
}
