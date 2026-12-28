import { useState } from 'react'
import { ExternalLink } from 'lucide-react-native'
import { BottomDrawer } from '../components/bottom-drawer/BottomDrawer'
import { TextField } from '../components/composer-input/TextField'
import { ListRow } from '../components/list/ListRow'
import { SheetHeader } from '../components/nav-bar/SheetHeader'
import { openGitHubLink } from '../bots/connectors/connector-link'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { SettingsNote, SettingsSection } from '../settings/settings-screen-frame'
import { useMobileColors } from '../theme/use-mobile-color-scheme'
import { runRpcOperation } from '../transport/rpc/rpc-operation'
import { teamGithubConnect } from './team-operations'
import { TEAM_WRITE, type TeamPage } from './use-team-page'

type Props = { page: TeamPage; visible: boolean; onClose: () => void; onConnected: () => void }

const NEW_TOKEN_URL = 'https://github.com/settings/personal-access-tokens/new'
/** The server's own limits (`TeamGithubConnectParams`), whose refusal is not written for people. */
const TOKEN_LENGTH = { min: 20, max: 400 }

/** Takes a GitHub token once. It goes to the server and is never shown again. */
export function TeamGithubSheet(props: Props) {
  return (
    <BottomDrawer visible={props.visible} onClose={props.onClose}>
      <GithubForm {...props} />
    </BottomDrawer>
  )
}

function GithubForm({ page, onClose, onConnected }: Props) {
  const t = useMobileTranslation()
  const colors = useMobileColors()
  const [token, setToken] = useState('')
  const [failure, setFailure] = useState<string | null>(null)
  const value = token.trim()

  const submit = async () => {
    if (value.length < TOKEN_LENGTH.min || value.length > TOKEN_LENGTH.max) {
      setFailure(
        t('settings.teamAccount.github.notAToken', 'That does not look like a GitHub token.')
      )
      return
    }
    setFailure(null)
    const refused = await page.save((client) =>
      runRpcOperation(client, teamGithubConnect, { token: value }, TEAM_WRITE)
    )
    if (refused !== null) {
      setFailure(refused)
      return
    }
    onConnected()
    onClose()
  }

  return (
    <>
      <SheetHeader
        title={t('settings.teamAccount.github.dialogTitle', 'Connect your GitHub account')}
        leading={{ label: t('common.cancel', 'Cancel'), onPress: onClose }}
        trailing={{
          label: t('settings.teamAccount.github.connect', 'Connect'),
          onPress: () => void submit(),
          disabled: !page.canSave || !value
        }}
      />
      <SettingsSection
        first
        footer={t(
          'settings.teamAccount.github.dialogDescription',
          'Create a fine-grained token on GitHub for the repositories you work on, with read and write access to Contents and Pull requests.'
        )}
      >
        <ListRow
          title={t('settings.teamAccount.github.createToken', 'Create a token on GitHub')}
          accent
          leading={<ExternalLink size={18} color={colors.accentBlue} />}
          accessibilityRole="link"
          onPress={() => openGitHubLink(NEW_TOKEN_URL)}
        />
      </SettingsSection>
      <SettingsSection title={t('settings.teamAccount.github.token', 'GitHub token')}>
        <TextField
          secureTextEntry
          autoCapitalize="none"
          autoCorrect={false}
          value={token}
          onChangeText={setToken}
          accessibilityLabel={t('settings.teamAccount.github.token', 'GitHub token')}
        />
      </SettingsSection>
      <SettingsNote error={failure !== null}>
        {failure ??
          t(
            'settings.teamAccount.github.tokenHint',
            'The server checks it with GitHub, stores it encrypted and never shows it again.'
          )}
      </SettingsNote>
    </>
  )
}
