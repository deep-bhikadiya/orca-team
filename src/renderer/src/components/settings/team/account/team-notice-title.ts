import { translate } from '@/i18n/i18n'
import { useAppStore } from '@/store/index'
import type { RuntimeClientTarget } from '../../../../../../shared/remote-runtime/host-catalog/runtime-client-target'

/** Says which server a notice is about once more than one is saved. A browser has only its own. */
export function teamNoticeTitle(target: RuntimeClientTarget, notice: string): string {
  const { runtimeEnvironments } = useAppStore.getState()
  const server =
    target.kind === 'environment' && runtimeEnvironments.length > 1
      ? runtimeEnvironments.find(({ id }) => id === target.environmentId)?.name
      : undefined
  return server
    ? translate('settings.teamAccount.noticeFrom', '{{server}}: {{notice}}', { server, notice })
    : notice
}
