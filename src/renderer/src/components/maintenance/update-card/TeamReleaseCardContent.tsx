import { useTranslate } from '@/i18n/use-translate'
import { openAppHttpLink } from '@/lib/browser/navigation/app-http-link-open'
import { Button } from '../../ui/button'
import { NoticeCloseButton } from '../../ui/notice-close-button'

/** Orca Team: names a newer release and where to get it, since the app never installs one itself. */
export function TeamReleaseCardContent({
  release,
  releaseUrl,
  onClose
}: {
  release: string
  releaseUrl: string
  onClose: () => void
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <div className="flex flex-col gap-2.5 p-3.5">
      <NoticeCloseButton
        label={t('auto.components.UpdateCard.318d3b4bc7', 'Dismiss update')}
        onClick={onClose}
      />
      <h3 className="text-sm font-semibold">
        {t('settings.teamRelease.available', '{{release}} is available', { release })}
      </h3>
      <p className="text-sm text-muted-foreground">
        {t(
          'settings.teamRelease.getIt',
          "This app doesn't update itself. Get the new version from its release page."
        )}
      </p>
      <Button
        variant="default"
        size="sm"
        onClick={() => openAppHttpLink(releaseUrl, { destination: 'system' })}
        className="mt-0.5 w-full cursor-pointer"
      >
        {t('settings.teamRelease.open', 'Open release page')}
      </Button>
    </div>
  )
}
