import type { SettingsSearchEntry } from '../../search/settings-search'
import { translate } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'
import { searchKeywords } from '../../search/settings-search-keywords'

export function getTeamAccountPaneSearchEntries(t: Translate = translate): SettingsSearchEntry[] {
  return [
    {
      title: t('settings.teamAccount.title', 'Your account'),
      description: t(
        'settings.teamAccount.description',
        'Who you are on this team server, your password and your GitHub account.'
      ),
      keywords: searchKeywords(
        [
          ['settings.teamAccount.search.picture', 'picture'],
          ['settings.teamAccount.search.photo', 'photo'],
          ['settings.teamAccount.search.avatar', 'avatar'],
          ['settings.teamAccount.search.password', 'password'],
          ['settings.teamAccount.search.email', 'email'],
          ['settings.teamAccount.search.role', 'role'],
          ['settings.teamAccount.search.signedIn', 'signed in'],
          ['settings.teamAccount.search.signIn', 'sign in'],
          ['settings.teamAccount.search.logOut', 'log out'],
          ['settings.teamAccount.search.github', 'github'],
          ['settings.teamAccount.search.token', 'token'],
          ['settings.teamAccount.search.devices', 'devices']
        ],
        t
      )
    }
  ]
}
