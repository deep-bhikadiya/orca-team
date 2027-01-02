// Orca Team: the models, effort levels and speeds of Settings › Team, for screenshots.
import { TeamAgentLimitParams } from '#shared/rpc-contract/team/team-agent-limit-params'
import type { AgentSessionModelOption } from '#shared/agent-session/options/model-catalog/agent-session-model-option'
import type { TeamAgentLimits as Limits } from '#shared/team/agent-limits'
import { defineFixture } from '../../../../component-fixtures/component-fixture'
import { TeamAgentLimits } from './TeamAgentLimits'

const LEVELS = { low: 'Low', medium: 'Medium', high: 'High', xhigh: 'Extra high', max: 'Max' }
const efforts = Object.entries(LEVELS).map(([value, label]) => ({ value, label }))

const model = (id: string, label: string, levels = efforts): AgentSessionModelOption => ({
  id,
  label,
  isDefault: false,
  efforts: levels
})

const CLAUDE: AgentSessionModelOption[] = [
  {
    ...model('opus', 'Opus'),
    chatEfforts: [...efforts, { value: 'ultracode', label: 'Ultracode' }]
  },
  model('claude-opus-5-6', 'Opus 5.6'),
  model('sonnet', 'Sonnet'),
  model('haiku', 'Haiku', [])
]
const MANY = Array.from({ length: 240 }, (_, index) =>
  model(`lab/model-${index + 1}`, `lab/Model ${index + 1}`, [])
)
const LIMITS: Limits = {
  claude: {
    models: [
      { id: 'sonnet', label: 'Sonnet' },
      { id: 'sonnet-4', label: 'Sonnet 4' }
    ],
    efforts: ['low', 'medium', 'high', 'xhigh'],
    speeds: []
  },
  codex: { efforts: ['medium', 'xhigh'], speeds: [{ id: 'fast', label: 'Fast' }] }
}

/** A made-up team server, and what the page has to do once it is there. */
function shows(
  models: readonly AgentSessionModelOption[],
  steps: readonly string[] = [],
  limits = LIMITS
) {
  return defineFixture({
    width: 760,
    setup: () => {
      let saved = limits
      const answers: Record<string, (params: unknown) => unknown> = {
        'bots.agentChoices': () => ({
          newChatAgents: ['claude', 'codex', 'opencode'].map((agent) => ({ agent }))
        }),
        'agentSession.modelCatalog': () =>
          models.length > 0 ? { origin: 'probe', models, fetchedAt: 1 } : { origin: 'unknown' },
        'team.agentLimits.get': () => ({ limits: saved }),
        'team.agentLimits.set': (params) => {
          const { agent, limit } = TeamAgentLimitParams.parse(params)
          const { [agent]: _previous, ...others } = saved
          saved = limit ? { ...others, [agent]: limit } : others
          return { limits: saved }
        }
      }
      window.api.runtime.call = async ({ method, params }) => ({
        id: 'example',
        ok: true,
        result: answers[method]?.(params),
        _meta: { runtimeId: 'example' }
      })
    },
    render: () => (
      <div className="settings-view-shell">
        <div className="p-6">
          <TeamAgentLimits target={{ kind: 'local' }} />
        </div>
      </div>
    ),
    interact: async (frame) => {
      for (const step of ['Claude', ...steps]) {
        await waitFor(() => find(frame, step)).then(
          (control) => steps.length > 0 && control.click()
        )
      }
      await new Promise((resolve) => setTimeout(resolve, 400))
    }
  })
}

/** A button, switch or box by the start of its text or name. */
const find = (frame: HTMLElement, name: string): HTMLElement | undefined =>
  [...frame.querySelectorAll<HTMLElement>('button, label')].find((control) =>
    (control.getAttribute('aria-label') ?? control.textContent ?? '').startsWith(name)
  )

async function waitFor(read: () => HTMLElement | undefined): Promise<HTMLElement> {
  for (let wait = 0; wait < 100; wait++) {
    const found = read()
    if (found) {
      return found
    }
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
  throw new Error('It did not show up.')
}

export const closed = shows(CLAUDE)
export const openWithLimits = shows(CLAUDE, ['Opus'])
export const nothingTicked = shows(CLAUDE, ['Sonnet', 'Sonnet 4'])
export const longList = shows(MANY, ['Limit models'], {})
export const listFailed = shows([], ['Limit effort levels'])
