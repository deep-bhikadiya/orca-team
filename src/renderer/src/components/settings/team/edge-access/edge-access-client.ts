import type { Translate } from '@/i18n/use-translate'
import type { EdgeAccessApi } from '../../../../../../shared/team/edge-access-api'
import { edgeAccessRefusalIn } from '../../../../../../shared/team/edge-access-refusal'

/** Null in the browser, where Cloudflare signs the person in itself. */
export function edgeAccessApi(): EdgeAccessApi | null {
  return window.api.runtimeEnvironments.edgeAccess ?? null
}

/** Access only fronts servers reached over a secure address, and Orca sends the token to no other. */
export function canHaveEdgeAccess(endpoint: string | null): endpoint is string {
  return endpoint !== null && endpoint.startsWith('wss://') && edgeAccessApi() !== null
}

export function edgeAccessHost(endpoint: string): string {
  try {
    return new URL(endpoint).hostname
  } catch {
    return endpoint
  }
}

/** What to tell the person when a connection error says that Cloudflare refused it; null otherwise. */
export function edgeAccessProblem(
  message: string | null | undefined,
  t: Translate
): { title: string; detail: string } | null {
  const refusal = edgeAccessRefusalIn(message)
  if (!refusal) {
    return null
  }
  return refusal === 'missing'
    ? {
        title: t('settings.edgeAccess.missing', 'Cloudflare Access token missing'),
        detail: t(
          'settings.edgeAccess.missingDetail',
          'Cloudflare Access protects this server and lets Orca through only with a token.'
        )
      }
    : {
        title: t('settings.edgeAccess.wrong', 'Cloudflare Access token refused'),
        detail: t(
          'settings.edgeAccess.wrongDetail',
          'Cloudflare Access did not accept the token for this server. It may be mistyped, expired or revoked.'
        )
      }
}
