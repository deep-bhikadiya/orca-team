// Orca Team: the models, levels or speeds of one agent to tick in Settings › Team. A long list scrolls and can be searched.
import React, { useId, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { useTranslate } from '@/i18n/use-translate'
import type { LimitRow } from '#shared/team/agent-limit-rows'
import { agentLimitWords, limitRowNote } from '#shared/team/words/team-agent-limit-words'
import {
  SETTINGS_GROUP_LIST_CLASS,
  SettingsGroupInsetList
} from '../../section-layout/SettingsGroup'

const SEARCH_FROM = 13

type ChecklistProps = {
  label: string
  rows: readonly LimitRow[]
  ticked: ReadonlySet<string>
  /** Gets every row that is ticked now, in the order of the list. */
  onChange: (ticked: LimitRow[]) => void
  /** Whether the agent's own list is known, so that a row can be missing from it. */
  listed: boolean
}

export function AgentLimitChecklist(props: ChecklistProps): React.JSX.Element {
  const { label, rows, ticked, onChange, listed } = props
  const t = useTranslate()
  const words = agentLimitWords(t)
  const [query, setQuery] = useState('')
  const searchable = rows.length >= SEARCH_FROM
  const wanted = searchable ? query.trim().toLowerCase() : ''
  const shown = rows.filter((row) =>
    `${row.label}\n${row.detail ?? ''}\n${row.id}`.toLowerCase().includes(wanted)
  )
  const allTicked = shown.every(({ id }) => ticked.has(id))
  const tick = (changed: readonly LimitRow[], on: boolean): void => {
    const ids = new Set(changed.map(({ id }) => id))
    onChange(rows.filter(({ id }) => (ids.has(id) ? on : ticked.has(id))))
  }
  const list = shown.map((row) => (
    <TickRow
      key={row.id}
      label={row.label}
      detail={row.detail}
      note={limitRowNote(row, listed, words)}
      ticked={ticked.has(row.id)}
      onChange={(on) => tick([row], on)}
    />
  ))
  return (
    <div role="group" aria-label={label} className="space-y-2 pb-3">
      {searchable ? (
        <div className="flex items-center gap-2">
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t('agentPicker.searchModels', 'Search models')}
            aria-label={t('agentPicker.searchModels', 'Search models')}
          />
          <Button
            variant="ghost"
            size="sm"
            disabled={shown.length === 0}
            onClick={() => tick(shown, !allTicked)}
          >
            {allTicked ? words.untickAll : words.tickAll}
          </Button>
        </div>
      ) : null}
      {!searchable ? (
        <div className={SETTINGS_GROUP_LIST_CLASS}>{list}</div>
      ) : shown.length > 0 ? (
        <SettingsGroupInsetList rowCount={shown.length} label={label}>
          {list}
        </SettingsGroupInsetList>
      ) : (
        <p role="status" className="text-xs text-muted-foreground">
          {t('agentPicker.noModels', 'No models match your search.')}
        </p>
      )}
    </div>
  )
}

function TickRow({
  label,
  detail,
  note,
  ticked,
  onChange
}: {
  label: string
  detail: string | undefined
  note: string | null
  ticked: boolean
  onChange: (ticked: boolean) => void
}): React.JSX.Element {
  const id = useId()
  return (
    <div className="flex min-h-9 items-center gap-3 px-3 py-1.5">
      <Checkbox id={id} checked={ticked} onCheckedChange={(next) => onChange(next === true)} />
      <label htmlFor={id} className="flex min-w-0 flex-1 items-center gap-2 text-sm">
        <span className="truncate" title={label}>
          {label}
        </span>
        {detail ? (
          <span className="min-w-0 truncate text-xs text-muted-foreground" title={detail}>
            {detail}
          </span>
        ) : null}
        {note ? <span className="shrink-0 text-xs text-muted-foreground">{note}</span> : null}
      </label>
    </div>
  )
}
