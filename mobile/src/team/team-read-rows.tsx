import type { ReactNode } from 'react'
import { ListRow } from '../components/list/ListRow'
import type { Translate } from '../i18n/mobile-i18n'
import { SettingsEmptyRow } from '../settings/settings-screen-frame'
import { intlLocaleFor } from '../i18n/ui-intl-locale'
import { useMobileUiLocale } from '../i18n/use-mobile-translation'
import { hostRpcErrorText } from '../transport/rpc/rpc-refusal-message'

/** A section's rows once they are read; until then one row that says it loads, or what went wrong. */
export function teamReadRows<T>(
  read: { data: T | undefined; error: unknown; refetch: () => unknown },
  t: Translate,
  rows: (data: T) => ReactNode
): ReactNode {
  if (read.data !== undefined) {
    return rows(read.data)
  }
  return read.error ? (
    <ListRow
      key="failed"
      title={hostRpcErrorText(read.error, t)}
      wrapTitle
      value={t('common.retry', 'Retry')}
      onPress={() => void read.refetch()}
    />
  ) : (
    <SettingsEmptyRow key="loading">{t('common.loading', 'Loading…')}</SettingsEmptyRow>
  )
}

/** Writes a moment in the app's language, and again after that language changes. */
export function useTeamDateTime(): (at: number) => string {
  const locale = intlLocaleFor(useMobileUiLocale())
  return (at) => new Date(at).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' })
}
