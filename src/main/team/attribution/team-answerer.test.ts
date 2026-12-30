import { afterEach, describe, expect, it } from 'vitest'
import type { AgentJournalRenderItem } from '#shared/agent-session/journal/agent-session-journal-types'
import { ownApprovalRecord } from '#shared/agent-session/requests/prompts/agent-session-approval-record'
import { ORCHESTRATION_PERSON_APPROVAL_CALLER_PREFIX } from '#shared/orchestration/approvals/worker-approval-payload'
import { sayNativeChatApprovalEnglish } from '#shared/native-chat/input/native-chat-interactive-prompt'
import { projectReceiptDeviceItem } from '../../runtime/rpc/methods/structured-sessions/subscriptions/structured-agent-session-receipt-devices'
import type { TeamDeviceLink, TeamRole, TeamUser } from '../store/team-store-types'
import { setTeamDeviceLookup, type TeamDevice } from '../authz/team-device-ids'
import { setActiveTeamDirectory, TeamDirectory } from '../authz/team-directory'

type ReceiptReader = Parameters<typeof projectReceiptDeviceItem>[1]

const user = (id: string, role: TeamRole): TeamUser => ({
  id,
  email: `${id}@example.com`,
  displayName: id,
  gitName: null,
  gitEmail: null,
  role,
  status: 'active',
  hasPassword: true,
  createdAt: 1,
  updatedAt: 1,
  lastSignInAt: null
})
const link = (
  deviceId: string,
  userId: string,
  revokedAt: number | null = null
): TeamDeviceLink => ({ deviceId, userId, label: null, linkedAt: 1, linkedBy: null, revokedAt })

/** What someone on `reader` reads about a prompt that `resolvedBy` allowed. */
function record(resolvedBy: string, reader: string, devices: Record<string, string> = {}) {
  const item: AgentJournalRenderItem = {
    itemId: 'ask',
    revision: 1,
    sequence: 1,
    observedAt: 1,
    body: {
      kind: 'approval',
      title: 'Bash',
      toolName: 'Bash',
      detail: null,
      options: [{ id: 'yes', label: 'Yes', intent: 'allow_once' }],
      resolution: { state: 'resolved', selectedOptionId: 'yes', resolvedBy, resolvedAt: 1 }
    }
  }
  const host = {
    pairedDeviceName: (id: string) => devices[id] ?? null,
    readMachineName: () => 'the server'
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: who answered is read from these two names only.
  const runtime = { parts: { host } } as unknown as ReceiptReader['runtime']
  const { body } = projectReceiptDeviceItem(item, {
    runtime,
    clientKind: 'runtime',
    caller: { kind: 'paired-device', deviceId: reader }
  })
  if (body.kind !== 'approval') {
    throw new Error('The approval turned into something else.')
  }
  const { sentence, person } = ownApprovalRecord(body, sayNativeChatApprovalEnglish)
  return person ? `${person}: ${sentence}` : sentence
}

describe('who answered an agent', () => {
  afterEach(() => {
    setActiveTeamDirectory(null)
    setTeamDeviceLookup(() => undefined)
  })

  it('is told to everyone else in the team, and stays "you" for the person', () => {
    const directory = new TeamDirectory()
    directory.replace(
      [user('Ann', 'owner'), user('Ben', 'member')],
      [link('ann-mac', 'Ann'), link('ben-mac', 'Ben'), link('ben-old', 'Ben', 5)]
    )
    setActiveTeamDirectory(directory)
    // What the server keeps of its devices, as after a restart: nobody has connected again yet.
    const devices: TeamDevice[] = [
      { deviceId: 'ann-mac' },
      { deviceId: 'ben-mac' },
      { deviceId: 'ben-phone', forkedFrom: 'ben-mac' },
      { deviceId: 'paired-by-hand' }
    ]
    setTeamDeviceLookup((id) => devices.find(({ deviceId }) => deviceId === id))

    expect(record('ben-mac', 'ann-mac')).toBe('Ben: personAllowed')
    expect(record('ben-phone', 'ann-mac')).toBe('Ben: personAllowed')
    expect(record('ben-phone', 'ben-mac')).toBe('youAllowed')
    // Signed out since, so the server has only the sign-in it once had.
    expect(record('ben-old', 'ann-mac')).toBe('Ben: personAllowed')
    expect(record('paired-by-hand', 'ben-mac')).toBe('Ann: personAllowed')
    expect(record('trusted-local:desktop', 'ben-mac')).toBe('Ann: personAllowed')
    // Nobody can say who this was, so nobody is named, least of all the reader or the owner.
    expect(record('forgotten-phone', 'ben-mac')).toBe('allowedUnnamed')
    expect(record('trusted-local:runtime', 'ben-mac')).toBe('allowedUnnamed')
    expect(record(`${ORCHESTRATION_PERSON_APPROVAL_CALLER_PREFIX}task`, 'ben-mac')).toBe(
      'allowedUnnamed'
    )
  })

  it("stays the reader's own on stock Orca, whichever device answered", () => {
    expect(record('phone', 'mac', { phone: 'My phone' })).toBe('youAllowed')
  })
})
