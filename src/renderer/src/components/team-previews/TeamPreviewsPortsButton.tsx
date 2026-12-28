import React from 'react'
import { MonitorPlay } from 'lucide-react'
import { isWebClientLocation } from '@/app-shell/platform/web-client-location'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { getRuntimeTargetHostId } from '@/runtime/rpc/targets/runtime-client-target'
import type { RuntimeClientTarget } from '../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { useTeamHosts } from '../settings/team/use-team-host'
import { requestWorkspacePreviews } from './workspace-previews'

/** In the Ports panel, whose own list can't show the apps people start from accounts of their own. */
export function TeamPreviewsPortsButton({
  target,
  worktreeId
}: {
  target: RuntimeClientTarget | null
  worktreeId: string
}): React.JSX.Element | null {
  const t = useTranslate()
  const hosts = useTeamHosts(target !== null)
  const host = hosts.find(
    (one) =>
      one.me.previewsApps &&
      target &&
      (isWebClientLocation() ||
        getRuntimeTargetHostId(one.target) === getRuntimeTargetHostId(target))
  )
  if (!host) {
    return null
  }
  return (
    <div className="border-b border-border px-3 py-2">
      <Button
        size="sm"
        variant="outline"
        className="w-full"
        onClick={() => requestWorkspacePreviews(host.target, worktreeId)}
      >
        <MonitorPlay />
        {t('team.previews.menu', 'Preview App')}
      </Button>
    </div>
  )
}
