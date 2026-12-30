import { Image, Text, View } from 'react-native'
import { connectorAskerInitials } from '../../../src/shared/connectors/connector-message-asker-view'
import {
  AUTO_REPO_COLORS,
  softMarkColors
} from '../../../src/shared/repository/appearance/repo-badge-color'
import { teamFaceColorIndex } from '../../../src/shared/team/team-pictures'
import { LIST_FACE_SLOT } from '../components/list/ListGroup'
import { useMobileColorScheme } from '../theme/use-mobile-color-scheme'

/** A person's picture, or their initials. Their name is beside it, so it says nothing by itself. */
export function TeamFace({
  userId,
  name,
  picture,
  size = LIST_FACE_SLOT
}: {
  userId: string
  name: string
  picture: string | undefined
  size?: number
}) {
  const scheme = useMobileColorScheme()
  const box = { width: size, height: size, borderRadius: size / 2 }
  if (picture) {
    return (
      <Image
        source={{ uri: picture }}
        style={box}
        accessibilityElementsHidden
        importantForAccessibility="no"
        accessibilityIgnoresInvertColors
      />
    )
  }
  const { background, foreground } = softMarkColors(
    AUTO_REPO_COLORS[teamFaceColorIndex(userId, AUTO_REPO_COLORS.length)],
    scheme
  )
  return (
    <View
      style={[box, { backgroundColor: background, alignItems: 'center', justifyContent: 'center' }]}
      aria-hidden
      importantForAccessibility="no-hide-descendants"
    >
      <Text
        allowFontScaling={false}
        style={{ color: foreground, fontSize: size * 0.42, fontWeight: '600' }}
      >
        {connectorAskerInitials(name)}
      </Text>
    </View>
  )
}
