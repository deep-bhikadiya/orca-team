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
import { LoadingSpinner } from '@/components/ui/LoadingSpinner'
import { useTranslate } from '@/i18n/use-translate'
import type { RuntimeClientTarget } from '../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import type { TeamProjectGithub } from '../../../../shared/team/team-records'
import {
  linkTeamProjectRepository,
  readTeamProjectGithub,
  unlinkTeamProjectRepository
} from '../settings/team/team-client'
import { TeamFace } from '../team-people/TeamFace'

/** Which GitHub repositories a project may use people's GitHub accounts for. */
export function TeamProjectGithubDialog({
  target,
  projectId,
  name,
  onClose
}: {
  target: RuntimeClientTarget
  projectId: string
  name: string
  onClose: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const [github, setGithub] = useState<TeamProjectGithub | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  const [busy, setBusy] = useState(true)
  const show = useCallback(async (answer: Promise<TeamProjectGithub>) => {
    setBusy(true)
    setFailure(null)
    await answer.then(setGithub, (error: unknown) =>
      setFailure(error instanceof Error ? error.message : String(error))
    )
    setBusy(false)
  }, [])
  useEffect(() => void show(readTeamProjectGithub(target, projectId)), [show, target, projectId])

  const isEmpty = github?.linked.length === 0 && github.found.length === 0
  const needsManager = github?.found.some((repository) => !repository.canLink) === true
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-[480px]">
        <DialogHeader>
          <DialogTitle>
            <span className="block truncate">
              {t('team.projectGithub.title', 'GitHub repositories of {{name}}', { name })}
            </span>
          </DialogTitle>
          <DialogDescription>
            {t(
              'team.projectGithub.description',
              'Link the repositories this project works with. Git here then uses the GitHub account of the person who asks for something: whoever clicks Push, or wrote the last message in a chat. Nothing can be pushed to a repository that is not linked, and it can only be read if it is public.'
            )}
          </DialogDescription>
        </DialogHeader>
        {!github && !failure ? <LoadingSpinner className="size-4" /> : null}
        {isEmpty ? (
          <p className="text-sm text-muted-foreground">
            {t(
              'team.projectGithub.empty',
              'This project has no GitHub repository yet. Add one as a Git remote, then link it here.'
            )}
          </p>
        ) : null}
        {github && !isEmpty ? (
          <ul className="scrollbar-sleek max-h-80 divide-y divide-border overflow-y-auto rounded-lg border border-border">
            {github.linked.map(({ repoId, fullName, canPush, addedBy, addedById }) => (
              <RepositoryRow
                key={repoId}
                name={fullName}
                badge={canPush ? null : t('team.projectGithub.readOnly', 'Read only')}
                face={
                  addedBy && addedById ? (
                    <TeamFace
                      target={target}
                      userId={addedById}
                      name={addedBy}
                      className="size-4"
                    />
                  ) : null
                }
                detail={
                  addedBy
                    ? t('team.projectGithub.linkedBy', 'Linked by {{person}}', { person: addedBy })
                    : t('team.projectGithub.linked', 'Linked')
                }
              >
                {canPush ? null : (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    onClick={() => show(linkTeamProjectRepository(target, projectId, fullName))}
                  >
                    {t('team.projectGithub.allowPush', 'Allow pushing')}
                  </Button>
                )}
                {github.canUnlink ? (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    onClick={() => show(unlinkTeamProjectRepository(target, projectId, repoId))}
                  >
                    {t('team.projectGithub.unlink', 'Unlink')}
                  </Button>
                ) : null}
              </RepositoryRow>
            ))}
            {github.found.map(({ remote, fullName, canLink }) => (
              <RepositoryRow
                key={fullName}
                name={fullName}
                badge={null}
                detail={
                  remote === null
                    ? t('team.projectGithub.foundSubmodule', 'Not linked · submodule')
                    : t('team.projectGithub.found', 'Not linked · remote {{remote}}', { remote })
                }
              >
                {canLink ? (
                  <Button
                    size="sm"
                    disabled={busy}
                    onClick={() => show(linkTeamProjectRepository(target, projectId, fullName))}
                  >
                    {t('team.projectGithub.link', 'Link')}
                  </Button>
                ) : null}
              </RepositoryRow>
            ))}
          </ul>
        ) : null}
        {needsManager ? (
          <p className="text-xs text-muted-foreground">
            {t(
              'team.projectGithub.askAdmin',
              'Ask a team admin to link more repositories or to unlink one.'
            )}
          </p>
        ) : null}
        {failure ? (
          <p role="alert" className="text-sm text-destructive">
            {failure}
          </p>
        ) : null}
        <DialogFooter>
          <Button size="sm" variant="outline" onClick={onClose}>
            {t('settings.team.link.done', 'Done')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function RepositoryRow({
  name,
  badge,
  face,
  detail,
  children
}: {
  name: string
  badge: string | null
  face?: React.ReactNode
  detail: string
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <li className="flex min-h-12 items-center gap-3 px-3 py-2">
      <span className="min-w-0 flex-1">
        <span className="flex min-w-0 items-center gap-2">
          <span className="truncate text-sm font-medium">{name}</span>
          {badge ? <Badge variant="compactOutline">{badge}</Badge> : null}
        </span>
        <span className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
          {face}
          <span className="min-w-0 truncate">{detail}</span>
        </span>
      </span>
      {children}
    </li>
  )
}
