import React, { useCallback, useEffect, useState } from 'react'
import { RefreshCw } from 'lucide-react'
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
import type { TeamPreviewAudience, TeamPreviews } from '../../../../shared/team/team-previews'
import {
  openTeamPreview,
  readTeamPreviews,
  setTeamPreviewAudience,
  startTeamPreview,
  stopTeamPreview
} from './team-preview-client'
import type { TeamPreviewsRequest } from './team-previews-request'
import { TeamPreviewRow } from './TeamPreviewRow'
import { TeamPreviewStart } from './TeamPreviewStart'

/** Shows apps that run in a project in a browser tab, and lets a person choose who may see each one. */
export function TeamPreviewsDialog({
  target,
  projectId,
  name,
  link,
  onClose
}: TeamPreviewsRequest & { onClose: () => void }): React.JSX.Element {
  const t = useTranslate()
  const [shown, setShown] = useState<TeamPreviews | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  const [busy, setBusy] = useState(true)
  const run = useCallback(
    async (change?: Promise<unknown>) => {
      setBusy(true)
      setFailure(null)
      const failed = (error: unknown): void =>
        setFailure(error instanceof Error ? error.message : String(error))
      await change?.catch(failed)
      await readTeamPreviews(target, projectId).then(setShown, failed)
      setBusy(false)
    },
    [target, projectId]
  )
  useEffect(() => void run(), [run])
  const changeAudience = async (id: string, audience: TeamPreviewAudience): Promise<void> => {
    const changed = await setTeamPreviewAudience(target, projectId, id, audience)
    // At once, also if the list can't be read again: its link is another one now.
    setShown(
      (was) =>
        was && { ...was, previews: was.previews.map((one) => (one.id === id ? changed : one)) }
    )
  }

  const pathOf = (port: number): string => (link?.port === port ? link.path : '/')
  const mine = shown?.previews.filter((preview) => preview.startedBy === null) ?? []
  const startable =
    shown?.apps.filter(
      ({ port, hasPreview }) => !(hasPreview ?? mine.some((one) => one.port === port))
    ) ?? []
  const isLinkGone =
    shown && link && ![...shown.apps, ...shown.previews].some(({ port }) => port === link.port)
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent scrollable className="sm:max-w-[520px]">
        <DialogHeader>
          <DialogTitle>
            <span className="block truncate">
              {t('team.previews.title', 'Previews of {{name}}', { name })}
            </span>
          </DialogTitle>
          <DialogDescription>
            {t(
              'team.previews.description',
              'See an app that runs in this project in a browser tab, and choose who else can.'
            )}
          </DialogDescription>
        </DialogHeader>
        {!shown && !failure ? <LoadingSpinner className="size-4" /> : null}
        {shown?.address === 'missing' ? (
          <p className="text-sm text-muted-foreground">
            {t(
              'team.previews.off',
              'Previews are off, because this server has no web address for them. Whoever runs the server can set one with ORCA_TEAM_PREVIEW_ADDRESS.'
            )}
          </p>
        ) : null}
        {isLinkGone && shown.address !== 'missing' ? (
          <p className="text-sm text-muted-foreground">
            {t(
              'team.previews.portNotFound',
              "No app of yours or of this project's chats is running on port {{port}}.",
              { port: link.port }
            )}
          </p>
        ) : null}
        {shown && shown.address !== 'missing' && !shown.apps.length && !shown.previews.length ? (
          <p className="text-sm text-muted-foreground">
            {t(
              'team.previews.empty',
              "No app is running yet. Start one in a terminal of this project, for example with npm run dev, then check again. Teammates' own terminals are not listed."
            )}
          </p>
        ) : null}
        {startable.length > 0 ? (
          <TeamPreviewStart
            apps={startable}
            linkPort={link?.port}
            busy={busy}
            onStart={(port, audience) => {
              const started = startTeamPreview(target, projectId, port, audience)
              void run(
                openTeamPreview(
                  target,
                  started.then(({ id }) => id),
                  pathOf(port)
                )
              )
            }}
          />
        ) : null}
        {shown && shown.previews.length > 0 ? (
          <ul
            aria-label={t('team.previews.list', 'Previews')}
            className="divide-y divide-border rounded-lg border border-border"
          >
            {shown.previews.map((preview) => (
              <TeamPreviewRow
                target={target}
                key={preview.id}
                preview={preview}
                isRunning={
                  preview.isRunning ??
                  (preview.startedBy !== null ||
                    shown.apps.some(({ port }) => port === preview.port))
                }
                busy={busy}
                onOpen={() => void run(openTeamPreview(target, preview.id, pathOf(preview.port)))}
                onAudience={(audience) => void run(changeAudience(preview.id, audience))}
                onStop={() => void run(stopTeamPreview(target, projectId, preview.id))}
              />
            ))}
          </ul>
        ) : null}
        {shown?.address === 'this-computer' ? (
          <p className="text-xs text-muted-foreground">
            {t(
              'team.previews.thisComputer',
              'These links open only on the computer this server runs on.'
            )}
          </p>
        ) : null}
        {failure ? (
          <p role="alert" className="text-sm text-destructive">
            {failure}
          </p>
        ) : null}
        <DialogFooter>
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => void run()}>
            <RefreshCw />
            {t('team.previews.checkAgain', 'Check Again')}
          </Button>
          <Button size="sm" variant="outline" onClick={onClose}>
            {t('settings.team.link.done', 'Done')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
