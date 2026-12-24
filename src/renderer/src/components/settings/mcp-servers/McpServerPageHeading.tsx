import React from 'react'
import { BotToolLogo } from '@/components/bots/apps/BotToolLogo'
import type { McpServerView } from '@/runtime/mcp-servers/mcp-servers-client'
import { SettingsBackButton } from '../navigation/SettingsBackButton'

export function McpServerPageHeading({
  server,
  title,
  subtitle,
  subtitleTooltip,
  backLabel,
  onBack
}: {
  server: McpServerView
  title: string | null
  subtitle: string
  subtitleTooltip: string
  backLabel: string
  onBack: () => void
}): React.JSX.Element {
  return (
    <div className="flex items-center gap-4 pb-2">
      <SettingsBackButton label={backLabel} onBack={onBack} />
      <BotToolLogo name={server.name} detail={server.detail} size="lg" />
      <div className="min-w-0 space-y-1">
        <h2 className="truncate text-2xl leading-tight font-semibold" title={title ?? undefined}>
          {title}
        </h2>
        <p className="truncate font-mono text-xs text-muted-foreground" title={subtitleTooltip}>
          {subtitle}
        </p>
      </div>
    </div>
  )
}
