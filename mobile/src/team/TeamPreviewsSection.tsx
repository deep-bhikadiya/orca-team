// Previews of the apps that run in a project: open one, share its link, and choose who can see it.
import { useState } from 'react'
import { BottomDrawer } from '../components/bottom-drawer/BottomDrawer'
import { ListRow } from '../components/list/ListRow'
import { SheetHeader } from '../components/nav-bar/SheetHeader'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { useMobileCopyFeedback } from '../platform/clipboard/use-mobile-copy-feedback'
import { openExternalLink } from '../platform/external-links/external-link'
import { SettingsEmptyRow, SettingsNote, SettingsSection } from '../settings/settings-screen-frame'
import { useMobileColors } from '../theme/use-mobile-color-scheme'
import type { RpcClient } from '../transport/rpc/rpc-client-contract'
import { runRpcOperation } from '../transport/rpc/rpc-operation'
import {
  TEAM_PREVIEW_AUDIENCES,
  type TeamPreviewAudience
} from '../../../src/shared/team/team-previews'
import { teamPreviewAudienceText } from '../../../src/shared/team/words/team-preview-audience-text'
import { TeamFace } from './TeamFace'
import {
  teamPreviewAudienceSet,
  teamPreviewOpen,
  teamPreviewStart,
  teamPreviewStop,
  type PhoneTeamPreview
} from './team-operations'
import { teamReadRows } from './team-read-rows'
import { TEAM_WRITE, type TeamPage } from './use-team-page'
import { teamPreviewsQuery, useTeamPictures, useTeamQuery } from './use-team'

const REREAD_MS = 5000

/** A preview that runs, or an app that could be shown as one. */
type Picked = { port: number; preview: PhoneTeamPreview | null }

export function TeamPreviewsSection({ page, projectId }: { page: TeamPage; projectId: string }) {
  const t = useMobileTranslation()
  const colors = useMobileColors()
  // The server doesn't tell when an app starts or stops, and a page can't be pulled down to read it again.
  const previews = useTeamQuery(
    teamPreviewsQuery,
    page.server,
    { projectId },
    true,
    page.canSave && REREAD_MS
  )
  const pictures = useTeamPictures(
    page,
    previews.data?.previews.map(({ startedById }) => startedById) ?? []
  )
  const [picked, setPicked] = useState<Picked | null>(null)
  const address = previews.data?.address
  const portName = (port: number) => t('team.previews.port', 'Port {{port}}', { port })

  /** The address carries a sign-in for this person, which works once and for a minute. */
  const open = async (client: RpcClient, previewId: string) => {
    const { url } = await runRpcOperation(client, teamPreviewOpen, { previewId }, TEAM_WRITE)
    if (!(await openExternalLink(url))) {
      throw new Error(t('web.teamPreview.failed', "Can't open this preview"))
    }
  }

  return (
    <>
      <SettingsSection
        first
        title={t('team.previews.list', 'Previews')}
        footer={
          address === 'this-computer'
            ? t(
                'team.previews.thisComputer',
                'These links open only on the computer this server runs on.'
              )
            : t('team.phone.previewsHint', 'See an app that runs in this project in your browser.')
        }
      >
        {teamReadRows(previews, t, ({ address: reach, apps, previews: shown }) => {
          if (reach === 'missing') {
            return (
              <SettingsEmptyRow key="off">
                {t(
                  'team.previews.off',
                  'Previews are off, because this server has no web address for them. Whoever runs the server can set one with ORCA_TEAM_PREVIEW_ADDRESS.'
                )}
              </SettingsEmptyRow>
            )
          }
          const mine = new Set(shown.flatMap((one) => (one.startedBy === null ? [one.port] : [])))
          const startable = apps.filter(({ port, hasPreview }) => !(hasPreview ?? mine.has(port)))
          const isRunning = (one: PhoneTeamPreview) =>
            one.isRunning ?? (one.startedBy !== null || apps.some(({ port }) => port === one.port))
          if (shown.length + startable.length === 0) {
            return (
              <SettingsEmptyRow key="none">
                {t(
                  'team.phone.previewsEmpty',
                  'No app is running yet. Start one in a terminal of this project, for example with npm run dev, and it shows here.'
                )}
              </SettingsEmptyRow>
            )
          }
          return [
            ...shown.map((preview) => (
              <ListRow
                key={preview.id}
                subtitleIcon={
                  preview.startedBy && preview.startedById ? (
                    <TeamFace
                      userId={preview.startedById}
                      name={preview.startedBy}
                      picture={pictures.get(preview.startedById)}
                      size={16}
                    />
                  ) : undefined
                }
                title={portName(preview.port)}
                subtitle={
                  preview.startedBy === null
                    ? t('team.previews.byYou', 'Previewed by you')
                    : t('team.previews.by', 'Previewed by {{person}}', {
                        person: preview.startedBy
                      })
                }
                subtitleNote={
                  isRunning(preview)
                    ? undefined
                    : {
                        text: t('team.previews.notRunning', 'App not running'),
                        color: colors.textMuted
                      }
                }
                value={teamPreviewAudienceText(preview.audience, t).name}
                navigates
                onPress={() => setPicked({ port: preview.port, preview })}
              />
            )),
            ...startable.map(({ port, startedBy }) => (
              <ListRow
                key={`app ${port}`}
                title={portName(port)}
                subtitle={
                  startedBy === 'you'
                    ? t('team.phone.appByYou', 'Started by you, not shown yet')
                    : t('team.phone.appByChat', 'Started by a chat, not shown yet')
                }
                value={t('team.previews.start', 'Open Preview')}
                navigates
                onPress={() => setPicked({ port, preview: null })}
              />
            ))
          ]
        })}
      </SettingsSection>
      <BottomDrawer visible={picked !== null} onClose={() => setPicked(null)}>
        {picked ? (
          <PreviewSheet
            // Read again after each change, so the sheet follows what the server has.
            preview={
              previews.data?.previews.find((one) => one.id === picked.preview?.id) ?? picked.preview
            }
            title={portName(picked.port)}
            page={page}
            opensHere={address === 'web'}
            onClose={() => setPicked(null)}
            onOpen={(previewId) => page.save((client) => open(client, previewId))}
            onStart={(audience) =>
              page.save(async (client) => {
                const started = await runRpcOperation(
                  client,
                  teamPreviewStart,
                  { projectId, port: picked.port, audience },
                  TEAM_WRITE
                )
                setPicked({ port: started.port, preview: started })
                if (address === 'web') {
                  await open(client, started.id)
                }
              })
            }
            onAudience={(previewId, audience) =>
              page.save(async (client) => {
                await runRpcOperation(
                  client,
                  teamPreviewAudienceSet,
                  { projectId, previewId, audience },
                  TEAM_WRITE
                )
                // Its link is another one now, and nobody should copy the old one.
                await previews.refetch()
              })
            }
            onStop={async (previewId) => {
              const refused = await page.save((client) =>
                runRpcOperation(client, teamPreviewStop, { projectId, previewId }, TEAM_WRITE)
              )
              if (refused === null) {
                setPicked(null)
              }
              return refused
            }}
          />
        ) : null}
      </BottomDrawer>
    </>
  )
}

type Attempt = Promise<string | null>

function PreviewSheet({
  preview,
  title,
  page,
  opensHere,
  onClose,
  onOpen,
  onStart,
  onAudience,
  onStop
}: {
  preview: PhoneTeamPreview | null
  title: string
  page: TeamPage
  opensHere: boolean
  onClose: () => void
  onOpen: (previewId: string) => Attempt
  onStart: (audience: TeamPreviewAudience) => Attempt
  onAudience: (previewId: string, audience: TeamPreviewAudience) => Attempt
  onStop: (previewId: string) => Attempt
}) {
  const t = useMobileTranslation()
  const { copyText, copiedText } = useMobileCopyFeedback()
  const [wanted, setWanted] = useState<TeamPreviewAudience>('project')
  const [failure, setFailure] = useState<string | null>(null)
  const audience = preview?.audience ?? wanted
  const canChange = preview === null || preview.canChange
  const attempt = (work: Attempt) => void work.then(setFailure)
  return (
    <>
      <SheetHeader title={title} trailing={{ label: t('common.done', 'Done'), onPress: onClose }} />
      {failure ? <SettingsNote error>{failure}</SettingsNote> : null}
      <SettingsSection
        first
        radioGroup={canChange}
        title={t('team.previews.who', 'Who can see it')}
        footer={teamPreviewAudienceText(audience, t).note}
      >
        {canChange ? (
          TEAM_PREVIEW_AUDIENCES.map((one) => (
            <ListRow
              key={one}
              title={teamPreviewAudienceText(one, t).name}
              selected={audience === one}
              disabled={!page.canSave}
              onPress={() => (preview ? attempt(onAudience(preview.id, one)) : setWanted(one))}
            />
          ))
        ) : (
          <ListRow title={teamPreviewAudienceText(audience, t).name} />
        )}
      </SettingsSection>
      <SettingsSection>
        {preview === null ? (
          <ListRow
            key="start"
            title={t('team.previews.start', 'Open Preview')}
            accent
            disabled={!page.canSave}
            onPress={() => attempt(onStart(wanted))}
          />
        ) : opensHere ? (
          <ListRow
            key="open"
            title={t('team.previews.open', 'Open')}
            accent
            disabled={!page.canSave}
            onPress={() => attempt(onOpen(preview.id))}
          />
        ) : null}
        {preview ? (
          <ListRow
            key="copy"
            title={
              copiedText === preview.url
                ? t('common.copied', 'Copied')
                : t('settings.team.link.copy', 'Copy link')
            }
            disabled={!page.canSave}
            onPress={() =>
              void copyText(preview.url, () =>
                setFailure(t('team.phone.linkNotCopied', "Couldn't copy the link."))
              )
            }
          />
        ) : null}
        {preview?.canChange ? (
          <ListRow
            key="stop"
            title={t('team.previews.stop', 'Stop')}
            destructive
            disabled={!page.canSave}
            onPress={() => attempt(onStop(preview.id))}
          />
        ) : null}
      </SettingsSection>
    </>
  )
}
