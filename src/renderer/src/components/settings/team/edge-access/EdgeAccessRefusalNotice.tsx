import React, { useState } from 'react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { EdgeAccessTokenDialog } from './EdgeAccessTokenDialog'
import { canHaveEdgeAccess, edgeAccessProblem } from './edge-access-client'

/** Explains a Cloudflare refusal and takes the token right there. */
export function EdgeAccessRefusalNotice({
  message,
  endpoint,
  onChanged
}: {
  message: string
  endpoint: string | null
  onChanged: () => void
}): React.JSX.Element | null {
  const t = useTranslate()
  const [open, setOpen] = useState(false)
  const problem = edgeAccessProblem(message, t)
  if (!problem) {
    return null
  }
  return (
    <div className="space-y-2">
      <div className="space-y-1">
        <p className="text-sm font-medium text-destructive">{problem.title}</p>
        <p className="text-xs text-muted-foreground">{problem.detail}</p>
      </div>
      {canHaveEdgeAccess(endpoint) ? (
        <Button type="button" variant="outline" size="xs" onClick={() => setOpen(true)}>
          {t('settings.edgeAccess.enter', 'Enter token')}
        </Button>
      ) : null}
      {open && endpoint ? (
        <EdgeAccessTokenDialog
          endpoint={endpoint}
          onChanged={onChanged}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </div>
  )
}
