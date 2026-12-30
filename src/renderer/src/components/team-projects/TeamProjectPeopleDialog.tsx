import React, { useCallback, useEffect, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { LoadingSpinner } from '@/components/ui/LoadingSpinner'
import { Switch } from '@/components/ui/switch'
import { useTranslate } from '@/i18n/use-translate'
import type { RuntimeClientTarget } from '../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import type { TeamUser } from '../../../../shared/team/team-records'
import { teamRoleLabel } from '../../../../shared/team/words/team-role-labels'
import { readTeamProjectPeople, setTeamProjectAccess } from '../settings/team/team-client'
import { TeamFace } from '../team-people/TeamFace'
import { useAccessSwitches } from '../settings/team/use-access-switches'

const SEARCH_FROM = 8

/** One project's side of Settings › Team › Projects: each switch saves on its own. */
export function TeamProjectPeopleDialog({
  target,
  selfId,
  projectId,
  name,
  onClose
}: {
  target: RuntimeClientTarget
  selfId: string
  projectId: string
  name: string
  onClose: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const [people, setPeople] = useState<TeamUser[] | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const save = useCallback(
    (userId: string, on: boolean) => setTeamProjectAccess(target, userId, projectId, on),
    [target, projectId]
  )
  const { granted, saving, setGranted, change } = useAccessSwitches(save)

  useEffect(() => {
    let live = true
    readTeamProjectPeople(target, projectId).then(
      (read) => {
        if (live) {
          setPeople(read.people)
          setGranted(read.granted)
        }
      },
      (error: unknown) => live && setFailure(error instanceof Error ? error.message : String(error))
    )
    return () => {
      live = false
    }
  }, [target, projectId, setGranted])

  const wanted = query.trim().toLowerCase()
  const shown = people?.filter((person) =>
    `${person.displayName}\n${person.email}`.toLowerCase().includes(wanted)
  )
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-[480px]">
        <DialogHeader>
          <DialogTitle>
            <span className="block truncate">
              {t('team.projectPeople.title', 'People in {{name}}', { name })}
            </span>
          </DialogTitle>
          <DialogDescription>
            {t(
              'team.projectPeople.description',
              'Members see this project only when they are turned on here.'
            )}
          </DialogDescription>
        </DialogHeader>
        {failure ? (
          <p role="alert" className="text-sm text-destructive">
            {failure}
          </p>
        ) : !people || !shown ? (
          <LoadingSpinner className="size-4" />
        ) : (
          <div className="space-y-3">
            {people.length >= SEARCH_FROM ? (
              <Input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={t('team.projectPeople.search', 'Search people')}
                aria-label={t('team.projectPeople.search', 'Search people')}
              />
            ) : null}
            <ul className="scrollbar-sleek max-h-80 divide-y divide-border overflow-y-auto rounded-lg border border-border">
              {shown.map((person) => (
                <li key={person.id} className="flex min-h-12 items-center gap-3 px-3 py-2">
                  <TeamFace
                    target={target}
                    userId={person.id}
                    name={person.displayName}
                    className="size-7"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="flex min-w-0 items-center gap-2">
                      <span className="truncate text-sm font-medium">{person.displayName}</span>
                      {person.id === selfId ? (
                        <Badge variant="compactMuted">{t('settings.team.you', 'You')}</Badge>
                      ) : null}
                      {person.status === 'suspended' ? (
                        <Badge variant="compactOutline">
                          {t('settings.team.suspended', 'Suspended')}
                        </Badge>
                      ) : null}
                    </span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {person.email}
                    </span>
                  </span>
                  {person.role === 'member' ? (
                    <Switch
                      checked={granted.has(person.id)}
                      disabled={saving.has(person.id)}
                      onCheckedChange={(on) => change(person.id, on)}
                      aria-label={person.displayName}
                    />
                  ) : (
                    <span className="shrink-0 text-xs text-muted-foreground">
                      {t('team.projectPeople.always', '{{role}} · always has access', {
                        role: teamRoleLabel(person.role, t)
                      })}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
        <DialogFooter>
          <Button size="sm" onClick={onClose}>
            {t('settings.team.link.done', 'Done')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
