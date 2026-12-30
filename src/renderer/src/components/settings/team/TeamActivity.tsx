// Settings › Team: who did what and when, newest first.
import React, { useCallback, useEffect, useRef, useState } from 'react'
import { RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { LoadingSpinner } from '@/components/ui/LoadingSpinner'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { TeamFace } from '@/components/team-people/TeamFace'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import type { TeamActivityPage } from '../../../../../shared/team/team-records'
import { SettingsGroup } from '../section-layout/SettingsGroup'
import { teamActivityText } from '../../../../../shared/team/words/team-activity-text'
import { readTeamActivity, readTeamProjectNames } from './team-client'

const EVERYONE = 'everyone'

export function TeamActivity({ target }: { target: RuntimeClientTarget }): React.JSX.Element {
  const t = useTranslate()
  const locale = useIntlLocale()
  const [page, setPage] = useState<TeamActivityPage | null>(null)
  const [projects, setProjects] = useState<ReadonlyMap<string, string>>(new Map())
  const [person, setPerson] = useState(EVERYONE)
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  // Only the newest read lands: a slow one must not undo a later filter.
  const reads = useRef({ latest: 0 })

  const load = useCallback(
    async (beforeId?: number): Promise<void> => {
      const read = ++reads.current.latest
      setBusy(true)
      const settle = (apply: () => void): void => {
        if (reads.current.latest === read) {
          apply()
          setBusy(false)
        }
      }
      await readTeamActivity(target, {
        beforeId,
        userId: person === EVERYONE ? undefined : person
      }).then(
        (next) =>
          settle(() => {
            setFailure(null)
            setPage((shown) =>
              beforeId && shown ? { ...next, entries: [...shown.entries, ...next.entries] } : next
            )
          }),
        (error: unknown) =>
          settle(() => setFailure(error instanceof Error ? error.message : String(error)))
      )
    },
    [person, target]
  )

  useEffect(() => {
    const scope = reads.current
    void load()
    return () => {
      scope.latest++
    }
  }, [load])

  useEffect(() => {
    let live = true
    readTeamProjectNames(target).then(
      (names) => live && setProjects(names),
      // An entry then says "a project".
      () => {}
    )
    return () => {
      live = false
    }
  }, [target])

  const filterLabel = t('settings.team.activity.filter', 'Show activity of')
  return (
    <SettingsGroup
      title={t('settings.team.activity.title', 'Activity')}
      wrapAction
      action={
        <div className="flex items-center gap-2">
          <Select value={person} onValueChange={setPerson}>
            <SelectTrigger size="sm" className="w-44" aria-label={filterLabel}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={EVERYONE}>
                {t('settings.team.activity.everyone', 'Everyone')}
              </SelectItem>
              {(page?.people ?? []).map(({ id, name }) => (
                <SelectItem key={id} value={id}>
                  {name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button
            variant="outline"
            size="icon-sm"
            disabled={busy}
            aria-label={t('settings.team.activity.refresh', 'Refresh activity')}
            onClick={() => void load()}
          >
            <RefreshCw />
          </Button>
        </div>
      }
    >
      {page ? (
        page.entries.map((entry) => (
          <div
            key={entry.id}
            data-settings-row=""
            className="flex min-h-10 flex-wrap items-center gap-x-3 py-2"
          >
            {entry.actor?.id ? (
              <TeamFace
                target={target}
                userId={entry.actor.id}
                name={entry.actor.name}
                className="size-5"
              />
            ) : null}
            <span className="min-w-0 flex-1 basis-60 text-sm wrap-anywhere">
              {teamActivityText(entry, projects, t)}
            </span>
            <time
              dateTime={new Date(entry.at).toISOString()}
              className="shrink-0 text-xs text-muted-foreground"
            >
              {new Date(entry.at).toLocaleString(locale, {
                dateStyle: 'medium',
                timeStyle: 'short'
              })}
            </time>
          </div>
        ))
      ) : failure ? null : (
        <div className="py-4">
          <LoadingSpinner className="size-4" />
        </div>
      )}
      {page?.entries.length === 0 ? (
        <p className="py-4 text-sm text-muted-foreground">
          {t('settings.team.activity.empty', 'Nothing yet.')}
        </p>
      ) : null}
      {failure ? (
        <p role="alert" className="py-4 text-sm text-destructive">
          {failure}
        </p>
      ) : null}
      {page?.more ? (
        <div data-settings-row="" className="py-2">
          <Button
            variant="ghost"
            size="sm"
            disabled={busy}
            onClick={() => void load(page.entries.at(-1)?.id)}
          >
            {t('settings.team.activity.older', 'Show older')}
          </Button>
        </div>
      ) : null}
    </SettingsGroup>
  )
}
