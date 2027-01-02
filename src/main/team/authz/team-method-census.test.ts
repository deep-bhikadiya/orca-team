import { afterEach, beforeEach, expect, it } from 'vitest'
import { teammateMethodClass } from '../../bots/team-share/teammate-rules'
import { CALL_DECISIONS, KEY_DECISIONS } from './team-method-decisions.test-support'
import { terminalsEndedBy } from './team-ended-sessions'
import { panesPlacedBy } from './team-placed-panes'
import {
  EVERY_METHOD,
  alwaysChecked,
  answerTo,
  isAdminOnly,
  isKnownToTheTeam,
  miasOwnCall,
  signMiaIn,
  signOut,
  textFields,
  uncheckedFields,
  type AnyMethod
} from './team-method-census.test-support'

beforeEach(signMiaIn)
afterEach(signOut)

/** A list like `a.b c.* *.d`, which remembers what in it was never needed. */
function names(list: string) {
  const patterns = list.split(/\s+/).filter(Boolean)
  const unused = new Set(patterns)
  const matching = (name: string): string[] =>
    patterns.filter((pattern) => {
      const [start = '', end] = pattern.split('*')
      return end === undefined ? name === pattern : name.startsWith(start) && name.endsWith(end)
    })
  return {
    unused,
    has: (name: string): boolean => matching(name).length > 0,
    use: (name: string): void => matching(name).forEach((pattern) => unused.delete(pattern))
  }
}

/** Tried one by one in team-orchestration-methods.test.ts, by what Orca says each of its fields names. */
const isOrchestration = (method: AnyMethod): boolean => method.orchestrationAccess !== undefined

/** What upstream lets the people do whom an owner shares a single agent with: a hint for our own decision. */
const upstreamSays = (name: string): string =>
  `upstream's own rule for people an agent is shared with: ${teammateMethodClass(name)}`

const REFERENCE =
  /(worktree|workspace|repo|project|folder|session|chat|terminal|handle|pane|pty|tab|leaf|group|page|bot)(s|ids?|keys?|uuid)?$|(setup|automation|hook)ids?$/i
/** Everywhere else an item is a part of a chat. */
const BOTS_ITEM = /^bots\..*: items?$/

/** Let in only with a session, MCP server or open page that the server knows by its id, or answered with
 *  nothing. The tests of those rules have some; no other field of these calls names anything of somebody. */
const NEEDS_A_KNOWN_ID = names(
  `nativeChat.readSession nativeChat.subscribe aiVault.deleteSession aiVault.prepareSession* mcpServers.*
  browser.screencast.reclaimForDesktop mobileRelay.hosts.list mobileRelay.projectSections
  bots.chats.seen bots.import.sources bots.tools.update`
)

it(
  'every call the server has is decided for members, and so is every field that may name something of others',
  async () => {
    const calls = names(CALL_DECISIONS.map((row) => row.calls).join(' '))
    const rows = KEY_DECISIONS.map((row) => ({ keys: names(row.keys), calls: names(row.calls) }))
    const undecidedCalls: string[] = []
    const undecidedFields: string[] = []
    const neverLetIn: string[] = []

    for (const method of EVERY_METHOD) {
      if (isAdminOnly(method) || isOrchestration(method)) {
        continue
      }
      const own = await miasOwnCall(method)
      if (!own) {
        neverLetIn.push(method.name)
      }
      const unchecked = await uncheckedFields(method, own ?? {})
      const checked = new Set(
        textFields(method.params).filter((field) => !unchecked.includes(field))
      )
      const isDecided =
        (await answerTo(method, {})) === 'refused' ||
        isKnownToTheTeam(method) ||
        alwaysChecked(method.params, checked)
      if (!isDecided) {
        calls.use(method.name)
        undecidedCalls.push(
          ...(calls.has(method.name) ? [] : [`${method.name} (${upstreamSays(method.name)})`])
        )
      }
      for (const field of unchecked) {
        const steps = field.split('.').filter((step) => step !== '[]' && step !== '{}')
        // `worktree.selector` names the workspace.
        const key = steps.at(steps.length > 1 && steps.at(-1) === 'selector' ? -2 : -1) ?? ''
        if (!REFERENCE.test(key) && !BOTS_ITEM.test(`${method.name}: ${key}`)) {
          continue
        }
        const reasons = rows.filter((row) => row.calls.has(method.name) && row.keys.has(key))
        for (const row of reasons) {
          row.calls.use(method.name)
          row.keys.use(key)
        }
        undecidedFields.push(...(reasons.length > 0 ? [] : [`${method.name}: ${field}`]))
      }
    }

    expect(
      undecidedCalls,
      `Orca has calls that no team rule knows. Decide what a member may do with each of them:
  - nothing, it is for the owner and admins: add it to team-shared-setup.ts;
  - use it for their own projects or sessions only: check or narrow it in team-server-wide.ts;
  - use it, because it is about their own things or shared by everyone on purpose: say so in
    team-method-decisions.test-support.ts.`
    ).toEqual([])
    expect(
      neverLetIn.filter((name) => !NEEDS_A_KNOWN_ID.has(name)),
      `These calls are refused even with a member's own project in them, so this test can't tell which of their
  fields a rule reads. Give them what they ask for in MIAS_THINGS of team-method-census.test-support.ts.`
    ).toEqual([])
    expect(
      undecidedFields,
      `These fields sound as if they name a project, chat, terminal or pane, and a member can put a colleague's
  in them. Either let team-named-projects.ts read the field, or check the call in team-server-wide.ts, or say
  in KEY_DECISIONS of team-method-decisions.test-support.ts why it is harmless.`
    ).toEqual([])
    expect(
      [calls, ...rows.flatMap((row) => [row.keys, row.calls])].flatMap((list) => [...list.unused]),
      'Nothing needs these any more: take them out of team-method-decisions.test-support.ts.'
    ).toEqual([])
  },
  /* It makes every call the server has, many times. */ 60_000
)

const ENDS_SOMETHING =
  /^(archive|cancel|clear|close|delete|destroy|disconnect|end|kill|leave|purge|remove|reset|restart|rm|sleep|stop|teardown|terminate)$/i

/** By hand as well. What these end are chats, bots, runs, open pages and records, which belong to a project and not
 *  to one person. The last line names the calls with a rule of their own, or that name the terminal. */
const ENDS_NO_TERMINAL_OF_OTHERS = names(
  `agentActivity.clear agentSession.* aiVault.deleteSession artifacts.delete automation.* browser.*
  emulator.closeTab emulator.kill files.delete git.cancelGenerate* github.* jira.cancelGenerateIssueSummary
  bots.chats.close bots.chat.reset bots.delete bots.groups.delete bots.groups.stop bots.items.cancel bots.tools.*
  linear.commentDelete mcpServers.* mobileWeb.bundle.packStream.cancel project.deleteSecretBinding repo.cloneCancel repo.removeSparsePreset skills.previewDelete
  speech.dictation.cancel speech.models.delete team.* updater.restartImpact webhooks.delete workspaceSpace.cancel
  worktree.forceDeleteBranch
  projectGroup.delete projectHostSetup.delete terminal.* workspacePorts.*`
)

it("every call of a member that sounds as if it ends something is known to leave colleagues' terminals running", () => {
  const unknown = EVERY_METHOD.filter((method) => {
    const words = (method.name.split('.').at(-1) ?? '').split(/(?=[A-Z])/)
    return (
      words.some((word) => ENDS_SOMETHING.test(word)) &&
      !isAdminOnly(method) &&
      !isOrchestration(method) &&
      !terminalsEndedBy(method.name, {})
    )
  }).filter(({ name }) => {
    ENDS_NO_TERMINAL_OF_OTHERS.use(name)
    return !ENDS_NO_TERMINAL_OF_OTHERS.has(name)
  })
  expect(
    unknown.map(({ name }) => name),
    `Can one of these end or restart a terminal without naming it? Then let terminalsEndedBy in
  team-ended-sessions.ts say which, otherwise add it to the list here.`
  ).toEqual([])
  expect([...ENDS_NO_TERMINAL_OF_OTHERS.unused], 'Nothing needs these any more.').toEqual([])
})

/** By hand as well: a call that names a pane must fail here until somebody has looked whether it makes one. */
const MAKES_NO_PANE = names(
  `agentActivity.clear agentActivity.mark agentActivity.setRead agentSession.create agentSession.createSupport
  layout.apply markdown.readTab markdown.saveTab session.tabs.activate session.tabs.close
  session.tabs.closeLifecycle session.tabs.movePaneToNewTab notifications.setThreadSnooze terminal.agentId terminal.recoverPane
  terminal.resolvePane terminal.reveal ui.set`
)

it('every call of a member that names a pane is known to make none, or is checked', () => {
  const unknown = EVERY_METHOD.filter(
    (method) =>
      !isAdminOnly(method) &&
      !isOrchestration(method) &&
      panesPlacedBy(method.name, { leafId: 'leaf', root: {} }) === null &&
      textFields(method.params).some((field) => /leafId|paneKey/i.test(field))
  ).filter(({ name }) => {
    MAKES_NO_PANE.use(name)
    return !MAKES_NO_PANE.has(name)
  })
  expect(
    unknown.map(({ name }) => name),
    `Can one of these make a pane under an id that its caller picks? Then add it to MAKES_PANE in
  team-placed-panes.ts, otherwise to the list here. The commands of layout.apply have a test of their own.`
  ).toEqual([])
  expect([...MAKES_NO_PANE.unused], 'Nothing needs these any more.').toEqual([])
})
