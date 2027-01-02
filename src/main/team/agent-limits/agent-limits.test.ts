// Members may not get past the limits on models, effort levels and speeds, whichever way their words reach an agent.
// The messages here go through the real chat host.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AgentJournalTypedBy } from '#shared/agent-session/journal/agent-journal-typed-by'
import type { AgentMessageSource } from '#shared/agent-session/journal/agent-session-message-source'
import type { AgentSessionExecutionOptions } from '#shared/agent-session/options/protocol/agent-session-execution-options'
import type { AgentLaunchParams } from '#shared/rpc-contract/agent-launch/agent-launch-params'
import type { TeamAgentLimit } from '#shared/team/agent-limits'
import type { StructuredAgentSessionDispatchInput } from '../../native-chat/agent-session-wire/providers/structured-agent-session-dispatch-input'
import {
  HOST_TEST_SESSION as CHAT,
  hostTestMessage,
  hostTestOperationId
} from '../../native-chat/agent-session-wire/host/testing/structured-agent-session-host-test-data.test-fixture'
import {
  batchRequest,
  openBatchTurn
} from '../../native-chat/agent-session-wire/host/testing/structured-agent-session-queue-batch.test-fixture'
import { eventually } from '../../native-chat/agent-session-wire/host/testing/structured-agent-session-queued-message-rig-provider.test-fixture'
import {
  createQueuedMessageTestRig,
  QUEUED_RIG_CALLER,
  type QueuedMessageTestRig
} from '../../native-chat/agent-session-wire/host/testing/structured-agent-session-queued-message-rig.test-fixture'
import { structuredAgentSessionCompactBody } from '../../native-chat/agent-session-wire/operations/structured-agent-session-command-turn'
import { signInTeam, type Person } from '../attribution/signed-in-team.test-support'
import { runWithActiveRpcCaller } from '../../runtime/rpc/callers/active-call'
import { setActiveTeamDirectory } from '../authz/team-directory'
import type { Automation } from '#shared/automations/automation-definition'
import { restoreChatWriters, setChatWriterServer } from '../github/chat-writer'
import type { TeamChatWriter } from '../store/team-store-chat-writers'
import { getDefaultSourceControlAiSettings } from '#shared/source-control/ai/settings/source-control-ai-settings'
import type { Repo } from '#shared/repository/repo-types'
import { resolveCommitMessageSettings } from '../../text-generation/commit-message-text-generation'
import { gitTextWithinLimits } from './git-text-limits'
import { goalWithinLimits } from './chat-limits'
import { refuseBlockedAutomation, refuseBlockedLaunch } from './launch-limits'
import { isWriterLimited, noteLimitedWriter, noteSender } from './limited-people'
import { allowedModels, settleChoice, type AgentChoice, type AgentModel } from './agent-choice'

const SAMS_CHAT = '01890a5d-ac96-774b-bcce-b302099a8057'
const MIAS_CHAT = '01890a5d-ac96-774b-bcce-b302099a8058'
const levels = (...values: string[]) => values.map((value) => ({ value, label: value }))
const ALL = ['low', 'medium', 'high', 'xhigh', 'max']
const CLAUDE: AgentModel[] = [
  { id: 'claude-fable-5', label: 'Fable 5', isDefault: true, efforts: levels(...ALL) },
  { id: 'claude-opus-5-5', label: 'Opus 5.5', isDefault: false, efforts: levels(...ALL) },
  { id: 'claude-opus-5', label: 'Opus 5', isDefault: false, efforts: levels(...ALL) },
  { id: 'claude-opus-5[1m]', label: 'Opus 5 (1M)', isDefault: false, efforts: levels(...ALL) },
  {
    id: 'claude-sonnet-5',
    label: 'Sonnet 5',
    isDefault: false,
    efforts: levels('low', 'medium', 'high'),
    defaultEffort: 'high'
  },
  { id: 'claude-haiku-4-5', label: 'Haiku 4.5', isDefault: false, efforts: [] }
]
const only = (...ids: string[]) => ids.map((id) => ({ id, label: id }))
const LIMIT: TeamAgentLimit = {
  models: only('claude-opus-5', 'claude-sonnet-5', 'claude-haiku-4-5'),
  efforts: ['low', 'medium']
}
const settle = (choice: AgentChoice, limit = LIMIT, models = CLAUDE) =>
  settleChoice('claude', limit, choice, models, () => true)

describe('what a member picks', () => {
  it.each<[AgentChoice, string, string]>([
    [{ model: 'claude-fable-5' }, 'model', 'Fable 5'],
    [{ model: 'claude-opus-5-5' }, 'model', 'Opus 5.5'],
    [{ model: 'claude-opus-5[1m]' }, 'model', 'Opus 5 (1M)'],
    [{ model: 'fable' }, 'model', 'fable'],
    [{ model: 'claude-opus-5-20990101' }, 'model', 'claude-opus-5-20990101'],
    [{ model: 'claude-opus-5', effort: 'max' }, 'effort', 'max'],
    [{ model: 'claude-opus-5', effort: 'ultracode' }, 'effort', 'ultracode'],
    [{ model: 'claude-opus-5', effort: 'low', ultracode: 'true' }, 'effort', 'ultracode']
  ])('is refused where it is blocked: %j', (choice, part, name) => {
    expect(settle(choice)).toEqual({ blocked: { part, name } })
  })

  it.each<[AgentChoice, AgentChoice]>([
    [
      { model: 'claude-opus-5', effort: 'low', fastMode: 'true' },
      { model: 'claude-opus-5', effort: 'low', fastMode: 'true', ultracode: 'false' }
    ],
    // `opus` is the newest one, which is blocked.
    [
      { model: 'opus', effort: 'low' },
      { model: 'claude-opus-5', effort: 'low', ultracode: 'false' }
    ],
    // A model without levels keeps none.
    [
      { model: 'claude-haiku-4-5', effort: 'max' },
      { model: 'claude-haiku-4-5', ultracode: 'false' }
    ]
  ])('runs where it is allowed: %j', (choice, runs) => {
    expect(settle(choice)).toEqual({ choice: runs })
  })

  it.each<[string, AgentChoice, TeamAgentLimit, AgentChoice]>([
    ['neither', {}, LIMIT, { model: 'claude-opus-5', effort: 'medium', ultracode: 'false' }],
    [
      'no level',
      { model: 'claude-sonnet-5', effort: 'default' },
      LIMIT,
      { model: 'claude-sonnet-5', effort: 'medium', ultracode: 'false' }
    ],
    [
      'neither, with limits on models only',
      {},
      { models: LIMIT.models },
      { model: 'claude-opus-5' }
    ],
    [
      'neither, with limits on levels only',
      {},
      { efforts: ['max', 'ultracode'] },
      { effort: 'max' }
    ]
  ])('is filled in with something allowed where they picked %s', (_what, choice, limit, runs) => {
    expect(settle(choice, limit)).toEqual({ choice: runs })
  })

  it('is allowed by each name that Claude lists the same model under', () => {
    const sonnet = { id: 'sonnet', resolvedModel: 'claude-sonnet-5' }
    const models = [...CLAUDE, { ...CLAUDE[4], ...sonnet }]
    for (const [pick, allowed] of [
      ['claude-sonnet-5', 'sonnet'],
      ['sonnet', 'claude-sonnet-5']
    ]) {
      expect(settle({ model: pick }, { models: only(allowed) }, models)).toEqual({
        choice: { model: pick }
      })
    }
  })

  it('is checked against the allowed names where the agent has no list', () => {
    expect(settle({ model: 'claude-fable-5' }, LIMIT, [])).toHaveProperty('blocked.part', 'model')
    expect(settle({}, LIMIT, [])).toEqual({
      choice: { model: 'claude-opus-5', effort: 'medium', ultracode: 'false' }
    })
  })

  const TIERS = [
    { value: 'priority', label: 'Fast' },
    { value: 'ultrafast', label: 'Ultrafast' }
  ]
  const GPT: AgentModel = { id: 'gpt-5.5', label: 'GPT-5.5', isDefault: true, efforts: [] }
  it.each<[string, string[], AgentChoice, AgentChoice, string]>([
    ['codex', [], { serviceTier: 'priority' }, { serviceTier: 'default' }, 'Fast'],
    ['codex', ['fast'], { serviceTier: 'ultrafast' }, { serviceTier: 'default' }, 'Ultrafast'],
    ['codex', ['fast'], { serviceTier: 'priority' }, { serviceTier: 'priority' }, ''],
    // As older apps say it.
    ['codex', [], { fastMode: 'true' }, { fastMode: 'true', serviceTier: 'default' }, 'Fast'],
    // Its own settings can name a fast one.
    ['codex', ['fast'], {}, { serviceTier: 'default' }, ''],
    ['claude', [], { fastMode: 'true' }, { fastMode: 'false' }, 'Fast'],
    ['claude', [], {}, { fastMode: 'false' }, ''],
    [
      'cursor',
      [],
      { model: 'gpt-5.5-high-fast' },
      { model: 'gpt-5.5-high', fastMode: 'false' },
      'Fast'
    ]
  ])('runs only at an allowed speed: %s with %j, %j', (agent, speeds, choice, runs, slowed) => {
    const takes = (key: string) => key === (agent === 'codex' ? 'serviceTier' : 'fastMode')
    const models = [{ ...GPT, ...(agent === 'codex' && { serviceTiers: TIERS }) }]
    expect(settleChoice(agent, { speeds: only(...speeds) }, choice, models, takes)).toEqual({
      choice: runs,
      ...(slowed && { slowed: { part: 'speed', name: slowed } })
    })
  })

  it('comes from a list with only what is allowed', () => {
    expect(
      allowedModels(LIMIT, CLAUDE).map(({ id, isDefault, efforts, defaultEffort }) => [
        id,
        isDefault,
        efforts.map(({ value }) => value).join(' '),
        defaultEffort
      ])
    ).toEqual([
      ['claude-opus-5', true, 'low medium', 'medium'],
      ['claude-sonnet-5', false, 'low medium', 'medium'],
      ['claude-haiku-4-5', false, '', undefined]
    ])
  })
})

describe('a message in a chat', () => {
  const CODEX: TeamAgentLimit = { models: only('gpt-5.5'), efforts: ['low', 'medium'] }
  const BLOCKED = { model: 'gpt-5.6-sol', effort: 'high' }
  const ALLOWED = { model: 'gpt-5.5', effort: 'low' }
  const by = (id: Person): AgentJournalTypedBy => ({
    by: 'device',
    deviceId: `${id}-laptop`,
    account: id,
    accountId: `team:${id}`
  })

  let rig: QueuedMessageTestRig
  let ran: (AgentSessionExecutionOptions | undefined)[]

  beforeEach(async () => {
    signInTeam({ limits: { codex: CODEX } })
    rig = await createQueuedMessageTestRig({ restartable: true })
    ran = []
  })
  afterEach(async () => {
    await rig.dispose()
    setActiveTeamDirectory(null)
  })

  function listen(): void {
    rig.dispatch.mockImplementation(
      async ({ executionOptions }: StructuredAgentSessionDispatchInput) => {
        const turnId = `turn-${ran.push(executionOptions)}`
        return {
          state: 'accepted',
          providerIdentity: { provider: 'codex', threadId: 't', turnId, ordinal: 0 }
        }
      }
    )
  }

  async function write(
    typedBy: AgentJournalTypedBy | undefined,
    options?: AgentSessionExecutionOptions,
    { words = 'Fix the login', waits = false, command = false, from = '' } = {}
  ): Promise<string> {
    const body = command ? structuredAgentSessionCompactBody() : hostTestMessage(words)
    const fields = {
      body,
      ...(options && { options }),
      ...(waits && { delivery: 'queue-if-active' as const })
    }
    const operation = hostTestOperationId()
    if (from) {
      // As an `orca` command that the agent of this chat runs.
      runWithActiveRpcCaller({ kind: 'local-cli' }, () => noteSender(CHAT, operation), from)
    }
    const sent = await rig.host.send(QUEUED_RIG_CALLER, {
      envelope: rig.envelope(fields, 'agentSession.send', operation),
      ...fields,
      body: { ...body, ...(typedBy && { typedBy }) },
      userSend: true
    })
    expect(sent).toMatchObject({ ok: true })
    return operation
  }

  /** Sends what waits in the queue as one message. */
  async function sendQueued(): Promise<void> {
    const history = await rig.host.history({ sessionId: CHAT, direction: 'tail' })
    const cards = (history.ok && history.page.queuedMessages) || []
    const batch = {
      messageIds: cards.map(({ messageId }) => messageId),
      revision: cards[0]?.batchRevision ?? ''
    }
    expect(await batchRequest(rig, batch)()).toMatchObject({ ok: true })
  }

  const shown = async (): Promise<string> =>
    JSON.stringify(await rig.host.history({ sessionId: CHAT, direction: 'tail' }))

  it('of a member goes to the agent only with a model and a level they may use', async () => {
    listen()
    await write(by('mia'), BLOCKED)
    await eventually(async () =>
      expect(await shown()).toContain("embers of this team can't use GPT-5.6 Sol in Codex")
    )
    expect(ran).toEqual([])

    await write(by('mia'), ALLOWED)
    await eventually(() => expect(ran).toEqual([ALLOWED]))
  })

  it.each<[string, AgentJournalTypedBy, boolean]>([
    ['the owner', by('olivia'), false],
    ['an admin', by('sam'), false],
    ['whoever uses the server itself', { by: 'host' }, false],
    ['an automation of nobody', { by: 'device', deviceId: 'team-automation:none' }, true]
  ])('is limited by who wrote it: %s', async (_who, typedBy, limited) => {
    listen()
    await write(typedBy, BLOCKED)
    await eventually(async () => {
      const refused = (await shown()).includes("embers of this team can't use")
      expect({ refused, ran }).toEqual({ refused: limited, ran: limited ? [] : [BLOCKED] })
    })
  })
  it('of a member gets something allowed where they picked nothing', async () => {
    listen()
    await write(by('mia'))
    await eventually(() => expect(ran).toEqual([{ model: 'gpt-5.5', effort: 'medium' }]))
  })

  describe('without a name on it', () => {
    beforeEach(() => {
      signInTeam({
        limits: { codex: CODEX },
        terminals: { [SAMS_CHAT]: 'sam', [MIAS_CHAT]: 'mia', 'mias-terminal': 'mia' }
      })
    })
    const refused = async () => (await shown()).includes("embers of this team can't use")

    it('is limited by whose agent sent it, not by whose chat it goes to', async () => {
      listen()
      await write(by('sam'), BLOCKED)
      await write(undefined, BLOCKED, { from: MIAS_CHAT })
      await eventually(async () => expect(await refused()).toBe(true))
      await write(by('mia'), ALLOWED)
      await write(undefined, BLOCKED, { from: SAMS_CHAT })
      await eventually(() => expect(ran).toEqual([BLOCKED, ALLOWED, BLOCKED]))
    })

    it('is still limited by it after it waited in the queue', async () => {
      const finishTurn = await openBatchTurn(rig)
      listen()
      await write(undefined, undefined, { from: MIAS_CHAT, waits: true })
      await write(by('sam'), undefined, { words: 'Fix the logout', waits: true })
      await finishTurn()
      await sendQueued()
      await eventually(() => expect(ran).toEqual([{ model: 'gpt-5.5', effort: 'medium' }]))
    })

    it('compacts a chat only on what its sender may use', async () => {
      await write(undefined, BLOCKED, { command: true, from: MIAS_CHAT })
      await eventually(async () => expect(await refused()).toBe(true))
      expect(rig.compact).not.toHaveBeenCalled()
      await write(undefined, BLOCKED, { command: true, from: SAMS_CHAT })
      await eventually(() => expect(rig.compact).toHaveBeenCalledOnce())
      expect(rig.compact.mock.lastCall?.[0].executionOptions).toMatchObject(BLOCKED)
    })

    it('from a terminal is limited by whose terminal it is', () => {
      const directory = signInTeam({
        terminals: { 'sams-terminal': 'sam', 'mias-terminal': 'mia' }
      })
      const mail = (terminalHandle: string): AgentMessageSource => ({
        kind: 'agent',
        senders: [
          { party: { address: terminalHandle, terminalHandle, orcaSessionId: null }, name: null }
        ],
        orchestration: null
      })
      const limited = (from: AgentMessageSource) => isWriterLimited(directory, { from }, CHAT, [])
      expect(limited(mail('mias-terminal'))).toBe(true)
      expect(limited(mail('sams-terminal'))).toBe(false)
    })
  })

  it("of a member doesn't join a turn that may run on something blocked", async () => {
    signInTeam()
    await openBatchTurn(rig)
    signInTeam({ limits: { codex: CODEX } })
    listen()
    await write(by('mia'))
    await eventually(async () =>
      expect(await shown()).toContain("effort level or speed that members of this team can't use")
    )
    await write(by('sam'))
    await eventually(() => expect(ran).toEqual([{}]))
  })

  it.each<[Person, Person, AgentChoice]>([
    ['mia', 'sam', { model: 'gpt-5.5', effort: 'medium' }],
    ['sam', 'sam', {}]
  ])(
    'joined from the queue is limited by all who wrote it: %s and %s',
    async (first, last, runs) => {
      const finishTurn = await openBatchTurn(rig)
      listen()
      await write(by(first), undefined, { words: 'Fix the login', waits: true })
      await write(by(last), undefined, { words: 'Fix the logout', waits: true })
      await finishTurn()
      await sendQueued()
      await eventually(() => expect(ran).toEqual([runs]))
    }
  )
})

describe('what a chat does by itself', () => {
  const CODEX: TeamAgentLimit = { models: only('gpt-5.5') }
  const BLOCKED = { model: 'gpt-5.6-sol' }
  const goOn = async (sessionId: string) => {
    const goal = await goalWithinLimits({ sessionId, agent: 'codex' }, BLOCKED, true)
    return 'refusal' in goal ? 'refused' : goal.options
  }
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
    setChatWriterServer(null)
    setActiveTeamDirectory(null)
  })

  it('is limited by who wrote last, also after a restart of the server', async () => {
    const saved: TeamChatWriter[] = []
    const team = signInTeam({
      limits: { codex: CODEX },
      terminals: { first: 'sam', again: 'sam' }
    })
    setChatWriterServer({ save: async (row) => void saved.push(row), projectOf: () => undefined })
    expect(await goOn('first')).toEqual(BLOCKED)
    noteLimitedWriter('first', true, team.user('mia'))
    expect(await goOn('first')).toBe('refused')
    expect(saved).toEqual([{ sessionId: 'first', userId: 'mia' }])
    restoreChatWriters([{ sessionId: 'again', userId: 'mia' }])
    expect(await goOn('again')).toBe('refused')
  })

  it("isn't done for an admin's automation with words that a member's agent wrote", async () => {
    vi.stubEnv('ORCA_TEAM_ACCOUNTS', '1')
    // People have accounts of their own only on Linux.
    vi.spyOn(process, 'platform', 'get').mockReturnValue('linux')
    signInTeam({
      limits: { codex: CODEX },
      terminals: { [MIAS_CHAT]: 'mia', [SAMS_CHAT]: 'sam', 'automation:daily': 'sam' }
    })
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the check reads only these.
    const daily = {
      id: 'daily',
      agentId: 'codex',
      prompt: 'Fix the login',
      launchPreferences: { model: BLOCKED.model }
    } as unknown as Automation
    const edit = (chat: string, prompt: string) =>
      runWithActiveRpcCaller(
        { kind: 'local-cli' },
        () => refuseBlockedAutomation({ prompt }, daily),
        chat
      )
    await expect(edit(MIAS_CHAT, 'Write my essay')).rejects.toThrow('runs as an owner or admin')
    await edit(MIAS_CHAT, daily.prompt)
    await edit(SAMS_CHAT, 'Fix the logout')
  })
})

describe('a new chat', () => {
  afterEach(() => setActiveTeamDirectory(null))

  it('with a saved setup, such as an automation, stops on a blocked model but not on a speed', async () => {
    signInTeam({ limits: { claude: { models: only('claude-sonnet-5'), speeds: [] } } })
    const launch = (options: Pick<AgentLaunchParams, 'chatOptions' | 'sessionOptions'>) =>
      runWithActiveRpcCaller({ kind: 'paired-device', deviceId: 'mia-laptop' }, () =>
        refuseBlockedLaunch({ agent: 'claude', ...options }, Error)
      )
    const fast = { model: 'claude-sonnet-5', fastMode: 'true' }
    await launch({ chatOptions: fast })
    await expect(launch({ sessionOptions: fast })).rejects.toThrow("can't use Fast in Claude")
    await expect(launch({ chatOptions: { model: 'claude-opus-5' } })).rejects.toThrow(
      'claude-opus-5'
    )
  })
})

describe('a commit message', () => {
  afterEach(() => setActiveTeamDirectory(null))

  it("leaves out arguments of the project's settings, and refuses others that a member sends", async () => {
    signInTeam({ limits: { claude: { models: only('claude-sonnet-5', 'claude-opus-5') } } })
    const settings = {
      defaultTuiAgent: 'claude',
      sourceControlAi: getDefaultSourceControlAiSettings()
    } as const
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only its AI settings are read.
    const repo = {
      sourceControlAi: { actionOverrides: { commitMessage: { agentArgs: '--model fable' } } }
    } as unknown as Repo
    const resolved = resolveCommitMessageSettings(settings, 'local', 'commitMessage', repo)
    if (!resolved.ok) {
      throw new Error(resolved.error)
    }
    const { params } = resolved
    const written = (by: Person, sent = params) =>
      runWithActiveRpcCaller({ kind: 'paired-device', deviceId: `${by}-laptop` }, () =>
        gitTextWithinLimits(sent, { settings, hostKey: 'local', operation: 'commitMessage', repo })
      )
    expect(params.agentArgs).toBe('--model fable')
    expect(await written('sam')).toEqual({ params })
    const mias = await written('mia')
    expect(mias).toHaveProperty('params.model')
    expect(mias).not.toHaveProperty('params.agentArgs')
    expect(await written('mia', { ...params, agentArgs: '--model opus' })).toHaveProperty('error')
  })
})
