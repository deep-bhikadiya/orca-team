// Orca Team: the server's bots, for what happens to one outside a call about it.
import type { Bot } from '#shared/bot-types'
import type { OrcaRuntimeService } from '../../runtime/orca-runtime'

let current: OrcaRuntimeService | null = null

/** Set as the server is built, before team mode starts. */
export function setTeamBotRuntime(runtime: OrcaRuntimeService | null): void {
  current = runtime
}

export const teamBotRuntime = (): OrcaRuntimeService | null => current

export const teamBots = (): readonly Bot[] => current?.parts.bots.wiredBots() ?? []
