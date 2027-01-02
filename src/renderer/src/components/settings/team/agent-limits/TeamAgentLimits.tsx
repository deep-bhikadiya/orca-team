// Orca Team: the part of Settings › Team that says which models, effort levels and speeds members may use.
import React, { useCallback, useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { LoadingSpinner } from '@/components/ui/LoadingSpinner'
import { useTranslate } from '@/i18n/use-translate'
import { optionCatalogAgent } from '#shared/agent-session/options/option-catalog-agent'
import { errorMessage } from '#shared/errors/error-message'
import type { RuntimeClientTarget } from '#shared/remote-runtime/host-catalog/runtime-client-target'
import { limitOf, type TeamAgentLimits as Limits } from '#shared/team/agent-limits'
import { agentLimitWords } from '#shared/team/words/team-agent-limit-words'
import { SettingsGroup } from '../../section-layout/SettingsGroup'
import { AgentLimitRow } from './AgentLimitRow'
import { readAgentLimits, readUsableAgents } from './agent-limits-client'

export function TeamAgentLimits({
  target
}: {
  target: RuntimeClientTarget
}): React.JSX.Element | null {
  const t = useTranslate()
  const words = agentLimitWords(t)
  const [limits, setLimits] = useState<Limits | null>(null)
  const [usable, setUsable] = useState<readonly string[] | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  // Only the newest read lands: a slow one must not undo a later change.
  const reads = useRef({ latest: 0 })

  const reload = useCallback(async (): Promise<void> => {
    const read = ++reads.current.latest
    const isNewest = (): boolean => reads.current.latest === read
    try {
      const saved = await readAgentLimits(target)
      if (isNewest()) {
        setLimits(saved)
        setFailure(null)
      }
      const agents = saved && (await readUsableAgents(target))
      if (isNewest()) {
        setUsable(agents)
      }
    } catch (error) {
      if (isNewest()) {
        setFailure(errorMessage(error))
      }
    }
  }, [target])

  useEffect(() => {
    const scope = reads.current
    const refresh = (): void => void reload()
    refresh()
    // Someone else may have changed them while this window was in the background.
    window.addEventListener('focus', refresh)
    return () => {
      scope.latest++
      window.removeEventListener('focus', refresh)
    }
  }, [reload])

  const show = (saved: Limits): void => {
    reads.current.latest++
    setLimits(saved)
  }

  if (!limits && !failure) {
    // Still reading, or an older server.
    return null
  }
  const agents = [
    ...new Set([...(usable ?? []).map(optionCatalogAgent), ...Object.keys(limits ?? {})])
  ]
  return (
    <SettingsGroup title={words.title} description={words.about}>
      {limits && (usable || failure)
        ? agents.map((agent) => (
            <AgentLimitRow
              key={agent}
              target={target}
              agent={agent}
              limit={limitOf(limits, agent)}
              onSaved={show}
              onRefused={() => void reload()}
            />
          ))
        : null}
      {failure ? (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 py-4">
          <p className="min-w-0 flex-1 text-sm text-destructive">{failure}</p>
          <Button variant="outline" size="sm" onClick={() => void reload()}>
            {t('settings.team.retry', 'Retry')}
          </Button>
        </div>
      ) : !usable ? (
        <div className="py-4">
          <LoadingSpinner className="size-4" />
        </div>
      ) : agents.length === 0 ? (
        <p className="py-4 text-sm text-muted-foreground">{words.noAgents}</p>
      ) : null}
    </SettingsGroup>
  )
}
