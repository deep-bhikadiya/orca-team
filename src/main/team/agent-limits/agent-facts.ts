// Orca Team: what the server knows of its agents, for checking a choice against the limits.
import { structuredAgentRuntimeMetadata } from '../../runtime/agent-session/installation/structured-agent-runtime-metadata'
import type { OrcaRuntimeService } from '../../runtime/orca-runtime'
import type { AgentFacts } from './limits-in-force'

/** A message waits for these, so a list that isn't there by then counts as unknown. */
const SAVED_MS = 300
const LISTING_MS = 3_000

export const agentFactsOf = (runtime: OrcaRuntimeService): AgentFacts => ({
  models: async (agent, sessionId) => {
    const catalog = await runtime.parts.chatHost.structuredAgentModelCatalog()
    if (!catalog) {
      return []
    }
    const by = (ms: number): { deadline: number } => ({ deadline: Date.now() + ms })
    const reads = [
      ...(sessionId ? [() => catalog.prepareSaved({ agent, sessionId, ...by(SAVED_MS) })] : []),
      // A chat often has no list of its own yet. The agent's is the one that the limits were picked from.
      () => catalog.prepareSaved({ agent, ...by(SAVED_MS) }),
      () => catalog.read({ agent, waitForListing: true, ...by(LISTING_MS) })
    ]
    for (const read of reads) {
      const list = await read().catch(() => null)
      if (list && list.origin !== 'unknown' && list.models.length > 0) {
        return list.models
      }
    }
    return []
  },
  takes: (agent, key) =>
    structuredAgentRuntimeMetadata(agent)?.definition.restingOptions.acceptsKey(key) ?? false
})
