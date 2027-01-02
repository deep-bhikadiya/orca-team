// Orca Team: what happens to bots as soon as their person's access changes. One whose person was suspended or removed
// stops at once. One whose person lost a project starts without it at its next message.
import type { Bot } from '#shared/bot-types'
import { releaseHeldBotMail } from '../../bots/chats/bot-paused-mail'
import { botToolRelay } from '../../bots/tool-relay/bot-tool-relay'
import { advanceBotToolsEpoch } from '../../bots/tools/bot-tools-revision'
import { botHomeFolder } from '../../bots/workspaces/bot-home'
import {
  getStructuredAgentSessionHost,
  onStructuredAgentSessionHostChanged
} from '../../native-chat/agent-session-wire/host/structured-agent-session-registry'
import type { OrcaRuntimeService } from '../../runtime/orca-runtime'
import { leftOutAtLaunch } from './team-bot-launch'
import { botHomeProject, isBotStopped } from './team-bot-people'
import { teamBotRuntime, teamBots } from './team-bot-runtime'

const RETRY_FIRST_MS = 30_000
const RETRY_LONGEST_MS = 60 * 60_000

/** What came for it while it stood still. */
function handOverMail(runtime: OrcaRuntimeService, bot: Bot): void {
  try {
    releaseHeldBotMail(runtime, bot)
  } catch (error) {
    console.warn('[team] could not hand a bot the mail that waited for it:', bot.id, error)
  }
}

/** Call what this answers each time the team was loaded. */
export function followBotPeople(): () => void {
  /** The bots that stand still, by id. */
  const stopped = new Set<string>()
  const leftOut = new Map<string, string>()

  const stop = async (bot: Bot, retryMs = RETRY_FIRST_MS): Promise<void> => {
    stopped.add(bot.id)
    // Every chat in its home: also its seats in groups, its looks around, and the workers it started there.
    let failures: unknown
    try {
      const host = getStructuredAgentSessionHost()
      failures = (await host?.sleepWorkspace(botHomeProject(bot)))?.failures
    } catch (error) {
      failures = error
    }
    if (failures) {
      console.warn('[team] could not stop every chat of a bot, retrying:', bot.id, failures)
      setTimeout(() => {
        if (isBotStopped(bot)) {
          void stop(bot, Math.min(retryMs * 2, RETRY_LONGEST_MS))
        }
      }, retryMs).unref()
    }
  }

  const followStops = (runtime: OrcaRuntimeService, bots: readonly Bot[]): void => {
    const changed = bots.filter((bot) => isBotStopped(bot) !== stopped.has(bot.id))
    for (const bot of changed) {
      if (!stopped.delete(bot.id)) {
        void stop(bot)
      } else if (!bot.paused) {
        handOverMail(runtime, bot)
      }
    }
    if (changed.length > 0) {
      const botIds = changed.map(({ id }) => id)
      runtime.parts.bots.botChangeNotices.changed({ kinds: ['bot'], botIds })
      // Theirs stop or go on too. It also has Orca Cloud hear which bots take messages from Slack and the like.
      runtime.parts.events.notifyAutomationsChanged({})
    }
  }

  /** The same as changing the bot's own project does: its running chats start anew at their next turn. */
  const followProjects = (runtime: OrcaRuntimeService, bots: readonly Bot[]): void => {
    for (const bot of bots) {
      const now = leftOutAtLaunch(bot, runtime.parts.host.store ?? undefined)
      const before = leftOut.get(bot.id)
      leftOut.set(bot.id, now)
      if (before !== undefined && before !== now) {
        const home = botHomeFolder(bot)
        advanceBotToolsEpoch(home)
        void botToolRelay.revokeHostMcp(bot.id, home)
        runtime.parts.events.notifyMcpServersChanged()
      }
    }
  }

  // Agents that outlived the server come back with the chats, which can be after the team was loaded.
  onStructuredAgentSessionHostChanged(() => {
    for (const bot of teamBots().filter(isBotStopped)) {
      void stop(bot)
    }
  })
  return () => {
    const runtime = teamBotRuntime()
    const bots = teamBots()
    if (runtime) {
      followStops(runtime, bots)
      followProjects(runtime, bots)
    }
  }
}
