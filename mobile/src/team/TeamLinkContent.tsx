import { Text, View } from 'react-native'
import { SheetHeader } from '../components/nav-bar/SheetHeader'
import { SheetPrimaryButton } from '../components/sheets/SheetPrimaryButton'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { useMobileCopyFeedback } from '../platform/clipboard/use-mobile-copy-feedback'
import { SettingsNote, SettingsSection } from '../settings/settings-screen-frame'
import { spacing, type } from '../theme/mobile-theme'
import { themedStyleSheet, useThemedStyles } from '../theme/themed-styles'
import { useState } from 'react'
import type { PhoneTeamInviteLink } from './team-operations'
import { useTeamDateTime } from './team-read-rows'

/** The one time a link can be read: the server keeps only its hash. */
export function TeamLinkContent({
  title,
  link,
  onClose
}: {
  title: string
  link: PhoneTeamInviteLink
  onClose: () => void
}) {
  const t = useMobileTranslation()
  const dateTime = useTeamDateTime()
  const styles = useThemedStyles(stylesSheet)
  const { copyText, copiedText } = useMobileCopyFeedback()
  const [copyFailed, setCopyFailed] = useState(false)
  const { url } = link
  return (
    <>
      <SheetHeader title={title} trailing={{ label: t('common.done', 'Done'), onPress: onClose }} />
      <SettingsNote>
        {url
          ? t(
              'settings.team.link.description',
              'Send this link to one person. It works once, until {{until}}, and is not shown again.',
              { until: dateTime(link.invite.expiresAt) }
            )
          : t(
              'settings.team.link.noAddress',
              'This server has no public address set, so there is no link to send.'
            )}
      </SettingsNote>
      {url ? (
        <>
          <SettingsSection
            footer={
              copyFailed ? (
                <SettingsNote error>
                  {t('team.phone.copyFailed', "Couldn't copy it. Hold the link to select it.")}
                </SettingsNote>
              ) : undefined
            }
          >
            <Text selectable style={styles.link}>
              {url}
            </Text>
          </SettingsSection>
          <View style={styles.button}>
            <SheetPrimaryButton
              label={
                copiedText === url
                  ? t('common.copied', 'Copied')
                  : t('settings.team.link.copy', 'Copy link')
              }
              onPress={() => {
                setCopyFailed(false)
                void copyText(url, () => setCopyFailed(true))
              }}
            />
          </View>
        </>
      ) : null}
    </>
  )
}

const stylesSheet = themedStyleSheet((colors) => ({
  link: { ...type.footnote, color: colors.textPrimary, padding: spacing.lg },
  button: { marginTop: spacing.lg }
}))
