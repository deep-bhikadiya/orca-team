import React, { useEffect, useState } from 'react'
import { toast } from 'sonner'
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
import { useMountedRef } from '@/hooks/useMountedRef'
import { useTranslate } from '@/i18n/use-translate'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import type { TeamUser } from '../../../../../shared/team/team-records'
import { readTeamProjects, setTeamProjectAccess, type TeamProject } from './team-client'

const SEARCH_FROM = 8

/** Each switch saves on its own, and the member's open Orca follows it. */
export function TeamProjectsDialog({
  target,
  member,
  onClose
}: {
  target: RuntimeClientTarget
  member: TeamUser
  onClose: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const mounted = useMountedRef()
  const [projects, setProjects] = useState<TeamProject[] | null>(null)
  const [granted, setGranted] = useState<ReadonlySet<string>>(new Set())
  const [saving, setSaving] = useState<ReadonlySet<string>>(new Set())
  const [failure, setFailure] = useState<string | null>(null)
  const [query, setQuery] = useState('')

  useEffect(() => {
    let live = true
    readTeamProjects(target, member.id).then(
      (read) => {
        if (live) {
          setProjects(read.projects)
          setGranted(read.granted)
        }
      },
      (error: unknown) => live && setFailure(error instanceof Error ? error.message : String(error))
    )
    return () => {
      live = false
    }
  }, [target, member.id])

  const change = (project: TeamProject, on: boolean): void => {
    const mark = (set: ReadonlySet<string>, present: boolean): ReadonlySet<string> => {
      const next = new Set(set)
      if (present) {
        next.add(project.id)
      } else {
        next.delete(project.id)
      }
      return next
    }
    setSaving((current) => mark(current, true))
    setTeamProjectAccess(target, member.id, project.id, on)
      .then(
        () => mounted.current && setGranted((current) => mark(current, on)),
        (error: unknown) => toast.error(error instanceof Error ? error.message : String(error))
      )
      .finally(() => mounted.current && setSaving((current) => mark(current, false)))
  }

  const wanted = query.trim().toLowerCase()
  const shown = projects?.filter((project) =>
    `${project.name}\n${project.path}`.toLowerCase().includes(wanted)
  )
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-[480px]">
        <DialogHeader>
          <DialogTitle>
            {t('settings.team.projects.title', 'Projects for {{name}}', {
              name: member.displayName
            })}
          </DialogTitle>
          <DialogDescription>
            {t('settings.team.projects.description', 'They see only the projects turned on here.')}
          </DialogDescription>
        </DialogHeader>
        {failure ? (
          <p role="alert" className="text-sm text-destructive">
            {failure}
          </p>
        ) : !projects || !shown ? (
          <LoadingSpinner className="size-4" />
        ) : projects.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {t('settings.team.projects.empty', 'No projects yet. Add one in the sidebar first.')}
          </p>
        ) : (
          <div className="space-y-3">
            {projects.length >= SEARCH_FROM ? (
              <Input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={t('settings.team.projects.search', 'Search projects')}
                aria-label={t('settings.team.projects.search', 'Search projects')}
              />
            ) : null}
            <ul className="scrollbar-sleek max-h-80 divide-y divide-border overflow-y-auto rounded-lg border border-border">
              {shown.map((project) => (
                <li key={project.id} className="flex items-center gap-3 px-3 py-2">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{project.name}</span>
                    <span
                      className="block truncate text-xs text-muted-foreground"
                      title={project.path}
                    >
                      {project.path}
                    </span>
                  </span>
                  <Switch
                    checked={granted.has(project.id)}
                    disabled={saving.has(project.id)}
                    onCheckedChange={(on) => change(project, on)}
                    aria-label={project.name}
                  />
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
