import type { ReactNode } from 'react'
import { ListRow } from '../components/list/ListRow'
import type { Translate } from '../i18n/mobile-i18n'
import { SettingsEmptyRow } from '../settings/settings-screen-frame'
import { getUiIntlLocale } from '../i18n/ui-intl-locale'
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

export const teamDateTime = (at: number): string =>
  new Date(at).toLocaleString(getUiIntlLocale(), { dateStyle: 'medium', timeStyle: 'short' })
