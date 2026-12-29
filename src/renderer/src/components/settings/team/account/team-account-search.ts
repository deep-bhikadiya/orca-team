import type { SettingsSearchEntry } from '../../search/settings-search'
import { translate } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'
import { searchKeywordTranslator } from '../../search/settings-search-keywords'

export function getTeamAccountPaneSearchEntries(t: Translate = translate): SettingsSearchEntry[] {
  const translateSearchKeyword = searchKeywordTranslator(t)
  return [
    {
      title: t('settings.teamAccount.title', 'Your account'),
      description: t(
        'settings.teamAccount.description',
        'Who you are on this team server, your password and your GitHub account.'
      ),
      keywords: [
        ...translateSearchKeyword('settings.teamAccount.search.password', 'password'),
        ...translateSearchKeyword('settings.teamAccount.search.email', 'email'),
        ...translateSearchKeyword('settings.teamAccount.search.role', 'role'),
        ...translateSearchKeyword('settings.teamAccount.search.signedIn', 'signed in'),
        ...translateSearchKeyword('settings.teamAccount.search.signIn', 'sign in'),
        ...translateSearchKeyword('settings.teamAccount.search.logOut', 'log out'),
        ...translateSearchKeyword('settings.teamAccount.search.github', 'github'),
        ...translateSearchKeyword('settings.teamAccount.search.token', 'token'),
        ...translateSearchKeyword('settings.teamAccount.search.devices', 'devices')
      ]
    }
  ]
}
