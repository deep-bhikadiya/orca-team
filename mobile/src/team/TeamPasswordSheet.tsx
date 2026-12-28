import { useState } from 'react'
import { BottomDrawer } from '../components/bottom-drawer/BottomDrawer'
import { TextField } from '../components/composer-input/TextField'
import { ListGroup } from '../components/list/ListGroup'
import { SheetHeader } from '../components/nav-bar/SheetHeader'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { SettingsNote } from '../settings/settings-screen-frame'
import { runRpcOperation } from '../transport/rpc/rpc-operation'
import { teamPasswordChange } from './team-operations'
import { TEAM_WRITE, type TeamPage } from './use-team-page'

type Props = { page: TeamPage; visible: boolean; onClose: () => void }

/** The server's own minimum (`TEAM_PASSWORD_MIN_LENGTH`), which refuses a shorter one anyway. */
const MIN_LENGTH = 10

export function TeamPasswordSheet(props: Props) {
  return (
    <BottomDrawer visible={props.visible} onClose={props.onClose}>
      <PasswordForm {...props} />
    </BottomDrawer>
  )
}

function PasswordForm({ page, onClose }: Props) {
  const t = useMobileTranslation()
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [again, setAgain] = useState('')
  const [failure, setFailure] = useState<string | null>(null)

  const submit = async () => {
    if (next.length < MIN_LENGTH) {
      setFailure(
        t('settings.teamAccount.password.tooShort', 'Use at least {{count}} characters.', {
          count: MIN_LENGTH
        })
      )
      return
    }
    if (next !== again) {
      setFailure(t('settings.teamAccount.password.mismatch', 'The two new passwords differ.'))
      return
    }
    setFailure(null)
    const refused = await page.save((client) =>
      runRpcOperation(
        client,
        teamPasswordChange,
        { currentPassword: current, newPassword: next },
        TEAM_WRITE
      )
    )
    if (refused !== null) {
      setFailure(refused)
      return
    }
    page.toast(t('settings.teamAccount.password.changed', 'Password changed'))
    onClose()
  }

  return (
    <>
      <SheetHeader
        title={t('settings.teamAccount.password.change', 'Change password')}
        leading={{ label: t('common.cancel', 'Cancel'), onPress: onClose }}
        trailing={{
          label: t('common.save', 'Save'),
          onPress: () => void submit(),
          disabled: !page.canSave || !current || !next || !again
        }}
      />
      <ListGroup>
        <TextField
          key="current"
          secureTextEntry
          autoFocus
          autoComplete="current-password"
          autoCapitalize="none"
          value={current}
          onChangeText={setCurrent}
          placeholder={t('settings.teamAccount.password.current', 'Current password')}
          accessibilityLabel={t('settings.teamAccount.password.current', 'Current password')}
        />
        <TextField
          key="next"
          secureTextEntry
          autoComplete="new-password"
          autoCapitalize="none"
          value={next}
          onChangeText={setNext}
          placeholder={t('settings.teamAccount.password.next', 'New password')}
          accessibilityLabel={t('settings.teamAccount.password.next', 'New password')}
        />
        <TextField
          key="again"
          secureTextEntry
          autoComplete="new-password"
          autoCapitalize="none"
          value={again}
          onChangeText={setAgain}
          placeholder={t('settings.teamAccount.password.again', 'New password again')}
          accessibilityLabel={t('settings.teamAccount.password.again', 'New password again')}
        />
      </ListGroup>
      <SettingsNote error={failure !== null}>
        {failure ??
          t(
            'settings.teamAccount.password.description',
            'You stay signed in here. Your other browsers and devices are signed out.'
          )}
      </SettingsNote>
    </>
  )
}
