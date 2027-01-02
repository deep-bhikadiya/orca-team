// Orca Team: one agent in Settings › Team, and what members may use with it. Changes wait for Save,
// which reconnects every member's apps for a moment.
import React, { useEffect, useId, useState } from 'react'
import { ChevronRight } from 'lucide-react'
import { toast } from 'sonner'
import { AgentIcon } from '@/components/agent/icons/AgentIcon'
import { sayNativeChatSessionOptionTranslated } from '@/components/native-chat/session/options/controls/native-chat-session-option-labels-text'
import { Button } from '@/components/ui/button'
import { Collapse } from '@/components/ui/collapse'
import { DelayedLoadingStatus } from '@/components/ui/DelayedLoadingStatus'
import { useMountedRef } from '@/hooks/useMountedRef'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { isTuiAgent } from '#shared/agent-launch/catalog/tui-agent-config'
import type { AgentSessionModelOption } from '#shared/agent-session/options/model-catalog/agent-session-model-option'
import { formatAgentTypeLabel } from '#shared/agent-status/presentation/agent-type-label'
import { nativeChatSessionChoiceLabel } from '#shared/native-chat/input/session-options/native-chat-session-option-labels'
import { errorMessage } from '#shared/errors/error-message'
import type { RuntimeClientTarget } from '#shared/remote-runtime/host-catalog/runtime-client-target'
import {
  allowsTheSame,
  limitEffortsOf,
  limitNamesOf,
  limitProblem
} from '#shared/team/agent-limit-draft'
import {
  limitEffortRows,
  limitModelRows,
  limitSpeedRows,
  type LimitRow
} from '#shared/team/agent-limit-rows'
import {
  limitsAnything,
  type TeamAgentLimit,
  type TeamAgentLimits
} from '#shared/team/agent-limits'
import { agentLimitSummary, agentLimitWords } from '#shared/team/words/team-agent-limit-words'
import { SettingsSwitchRow } from '../../form-controls/SettingsFormControls'
import { SettingsGroupNestedRows } from '../../section-layout/SettingsGroup'
import { AgentLimitChecklist } from './AgentLimitChecklist'
import { readAgentModels, saveAgentLimit } from './agent-limits-client'

const UNLIMITED: TeamAgentLimit = {}

/** Levels are named as in a chat's picker, also before the agent's own list is there. */
const withLevelName = (row: LimitRow): LimitRow => ({
  ...row,
  label: nativeChatSessionChoiceLabel(
    { value: row.id, label: row.label },
    sayNativeChatSessionOptionTranslated,
    'effort'
  )
})

export function AgentLimitRow({
  target,
  agent,
  limit,
  onSaved,
  onRefused
}: {
  target: RuntimeClientTarget
  agent: string
  /** What is saved; undefined while everything is allowed. */
  limit: TeamAgentLimit | undefined
  onSaved: (limits: TeamAgentLimits) => void
  /** Someone else may have changed it first. */
  onRefused: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const words = agentLimitWords(t)
  const panelId = useId()
  const mounted = useMountedRef()
  const [open, setOpen] = useState(false)
  const [models, setModels] = useState<readonly AgentSessionModelOption[] | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  /** A change, and what was saved as it was made: it goes once someone else has saved another. */
  const [edit, setEdit] = useState<{ to: TeamAgentLimit; from: TeamAgentLimit | undefined }>()
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!open) {
      return
    }
    const reading = new AbortController()
    readAgentModels(target, agent, reading.signal).then(
      (read) => {
        if (!reading.signal.aborted) {
          setModels(read)
          setFailure(null)
        }
      },
      (error: unknown) => {
        if (!reading.signal.aborted) {
          setModels((known) => known ?? [])
          setFailure(errorMessage(error))
        }
      }
    )
    return () => reading.abort()
  }, [open, target, agent, attempt])

  const rows = {
    models: limitModelRows(models ?? [], limit),
    efforts: limitEffortRows(models ?? [], limit).map(withLevelName),
    speeds: limitSpeedRows(agent, models ?? [], limit)
  }
  const isEdited =
    edit !== undefined && allowsTheSame(edit.from, limit) && !allowsTheSame(edit.to, limit)
  const shown = (isEdited ? edit.to : limit) ?? UNLIMITED
  const problem = limitProblem(shown)
  const change = (to: TeamAgentLimit): void => setEdit({ to, from: limit })
  const save = (): void => {
    setSaving(true)
    saveAgentLimit(target, agent, {
      limit: limitsAnything(shown) ? shown : null,
      was: limit ?? null
    })
      .then(
        (limits) => {
          toast.success(words.saved)
          if (mounted.current) {
            onSaved(limits)
          }
        },
        (error: unknown) => {
          toast.error(errorMessage(error))
          if (mounted.current) {
            onRefused()
          }
        }
      )
      .finally(() => mounted.current && setSaving(false))
  }

  return (
    // The button has the row's padding, so that the name stays in place when the panel opens.
    <div data-settings-row="" className="py-0!">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen(!open)}
        // Filled and ringed to the card's edges, as in SettingsNavigationRow.
        className="relative isolate flex min-h-11 w-full items-center gap-3 py-[9px] text-left outline-none after:absolute after:-inset-x-5 after:inset-y-0 after:-z-10 hover:after:bg-foreground/5 focus-visible:after:rounded-md focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-ring"
      >
        <AgentIcon agent={isTuiAgent(agent) ? agent : null} size={16} className="shrink-0" />
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-medium">{formatAgentTypeLabel(agent)}</span>
          <span className="mt-0.5 block wrap-anywhere text-settings-detail text-muted-foreground">
            {isEdited ? words.unsaved : agentLimitSummary(limit, rows, t)}
          </span>
        </span>
        <ChevronRight
          aria-hidden
          className={cn(
            'size-4 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none',
            open && 'rotate-90'
          )}
        />
      </button>
      <Collapse open={open} id={panelId}>
        <SettingsGroupNestedRows className="pb-3 pl-7">
          {models === null ? (
            <DelayedLoadingStatus
              label={t('agentPicker.catalogLoading', 'Loading models…')}
              className="min-h-8"
            />
          ) : (
            <fieldset disabled={saving} className="min-w-0">
              {models.length === 0 ? (
                <div className="flex items-center justify-between gap-3 py-2">
                  <p className="min-w-0 flex-1 text-xs text-muted-foreground">
                    {failure ?? words.noModels}
                  </p>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setModels(null)
                      setAttempt(attempt + 1)
                    }}
                  >
                    {t('settings.team.retry', 'Retry')}
                  </Button>
                </div>
              ) : null}
              {rows.models.length > 0 ? (
                <LimitPart
                  label={words.limitModels}
                  hint={words.limitModelsHint}
                  rows={rows.models}
                  ticked={shown.models?.map(({ id }) => id)}
                  listed={models.length > 0}
                  onChange={(ticked) =>
                    change({ ...shown, models: ticked && limitNamesOf(ticked) })
                  }
                />
              ) : null}
              {rows.efforts.length > 0 ? (
                <LimitPart
                  label={words.limitEfforts}
                  hint={words.limitEffortsHint}
                  rows={rows.efforts}
                  ticked={shown.efforts}
                  listed={models.length > 0}
                  onChange={(ticked) =>
                    change({ ...shown, efforts: ticked && limitEffortsOf(ticked) })
                  }
                />
              ) : null}
              {rows.speeds.length > 0 ? (
                <LimitPart
                  label={words.limitSpeeds}
                  hint={words.limitSpeedsHint}
                  rows={rows.speeds}
                  ticked={shown.speeds?.map(({ id }) => id)}
                  tickedFirst={[]}
                  listed={models.length > 0}
                  onChange={(ticked) =>
                    change({ ...shown, speeds: ticked && limitNamesOf(ticked) })
                  }
                />
              ) : null}
              {Object.values(rows).some((part) => part.length > 0) ? (
                <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                  {problem ? (
                    <p role="alert" className="min-w-0 flex-1 text-xs text-destructive">
                      {words[problem]}
                    </p>
                  ) : null}
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={!isEdited}
                    onClick={() => setEdit(undefined)}
                  >
                    {words.cancel}
                  </Button>
                  <Button size="sm" disabled={!isEdited || problem !== null} onClick={save}>
                    {words.save}
                  </Button>
                </div>
              ) : null}
            </fieldset>
          )}
        </SettingsGroupNestedRows>
      </Collapse>
    </div>
  )
}

/** A switch, and what to tick while it is on. */
function LimitPart({
  label,
  hint,
  rows,
  ticked,
  tickedFirst = rows,
  listed,
  onChange
}: {
  label: string
  hint: string
  rows: readonly LimitRow[]
  /** Undefined while this isn't limited. */
  ticked: readonly string[] | undefined
  /** As the switch goes on. */
  tickedFirst?: readonly LimitRow[]
  listed: boolean
  onChange: (ticked: readonly LimitRow[] | undefined) => void
}): React.JSX.Element {
  return (
    <>
      <SettingsSwitchRow
        label={label}
        description={hint}
        checked={ticked !== undefined}
        onChange={(on) => onChange(on ? tickedFirst : undefined)}
      />
      {ticked ? (
        <AgentLimitChecklist
          label={label}
          rows={rows}
          ticked={new Set(ticked)}
          listed={listed}
          onChange={onChange}
        />
      ) : null}
    </>
  )
}
