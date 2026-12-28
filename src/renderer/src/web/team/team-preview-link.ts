// Orca Team: someone without a sign-in at a preview's address is sent here with the preview's name.
import { parseWebPairingInput, readPairingInputFromLocation } from '../pairing/web-pairing'

/** Written by the team sign-in page (`team-web-pages.ts`), which the pairing link then replaces. */
const LINK_KEY = 'orca.team.openPreview'

export type TeamPreviewLink = { previewId: string; path: string }

/** Reads it once: opening Orca itself later must not lead back to the preview. */
export function takeTeamPreviewLink(): TeamPreviewLink | null {
  const kept = window.sessionStorage.getItem(LINK_KEY)
  window.sessionStorage.removeItem(LINK_KEY)
  return linkInAddress(window.location) ?? parseLink(kept ?? '')
}

function linkInAddress(location: Pick<Location, 'search' | 'hash'>): TeamPreviewLink | null {
  // Together with a pairing link it would ask whichever server that names, before anyone has agreed to it.
  if (parseWebPairingInput(readPairingInputFromLocation(location) ?? '')) {
    return null
  }
  const link = parseLink(location.search)
  // The browser keeps the part after # to itself, and carries it over from the preview's own address.
  return link && { ...link, path: link.path + location.hash }
}

function parseLink(search: string): TeamPreviewLink | null {
  const query = new URLSearchParams(search)
  const previewId = query.get('preview')
  const path = query.get('path')
  return previewId ? { previewId, path: path?.startsWith('/') ? path : '/' } : null
}

export const teamPreviewSignInPath = ({ previewId, path }: TeamPreviewLink): string =>
  `/team/sign-in?${new URLSearchParams({ preview: previewId, path })}`
