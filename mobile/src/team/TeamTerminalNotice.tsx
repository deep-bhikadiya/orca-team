// Orca Team: over a terminal that someone else started, whose it is and whether this person may see it
// or type in it, in the same words as on the desktop.
import { Eye, Keyboard, Lock } from 'lucide-react-native'
import { StyleSheet, Text, View } from 'react-native'
import { MobileStateView } from '../components/feedback/MobileStateView'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { radii, spacing, typography } from '../theme/mobile-theme'
import { themedStyleSheet, useThemedStyles } from '../theme/themed-styles'
import { useMobileColors } from '../theme/use-mobile-color-scheme'
import { teamTerminalsQuery, useTeamMe, useTeamQuery, type TeamServer } from './use-team'

export function TeamTerminalNotice({
  server,
  terminal
}: {
  server: TeamServer
  terminal: string | null
}) {
  const t = useMobileTranslation()
  const colors = useMobileColors()
  const styles = useThemedStyles(stylesSheet)
  const { data: me } = useTeamMe(server)
  const { data } = useTeamQuery(
    teamTerminalsQuery,
    server,
    { terminals: terminal ?? '' },
    Boolean(me && terminal)
  )
  const session = data?.terminals.find((one) => one.terminal === terminal)
  const access = session?.access
  if (!session?.owner || !access || access === 'own' || access === 'manage') {
    return null
  }
  const name = session.owner.displayName
  if (access === 'none') {
    return (
      <View style={styles.cover}>
        <MobileStateView
          icon={Lock}
          title={t('team.session.private', 'This is {{name}}’s session', { name })}
          message={t('team.session.askAdmin', 'Ask a team admin to share it with you.')}
        />
      </View>
    )
  }
  const Icon = access === 'view' ? Eye : Keyboard
  return (
    <View style={styles.label} pointerEvents="none">
      <Icon size={12} color={colors.textMuted} />
      <Text style={styles.text}>
        {access === 'view'
          ? t('team.session.sharedView', '{{name}}’s session · View only', { name })
          : t('team.session.sharedControl', '{{name}}’s session · You can type', { name })}
      </Text>
    </View>
  )
}

const stylesSheet = themedStyleSheet((colors) => ({
  cover: { ...StyleSheet.absoluteFill, backgroundColor: colors.bgBase },
  label: {
    position: 'absolute',
    top: spacing.sm,
    right: spacing.sm,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    borderRadius: radii.pill,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderSubtle,
    backgroundColor: colors.bgBase
  },
  text: { color: colors.textSecondary, fontSize: typography.metaSize }
}))
