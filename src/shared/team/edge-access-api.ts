// Orca Team: the desktop app's own store of Cloudflare Access tokens, as the settings page sees it.

export type EdgeAccessStatus = {
  host: string
  /** `file`: written by hand into edge-access.json. `unreadable`: saved, but this computer can't decrypt it. */
  source: 'app' | 'file' | 'unreadable' | null
  /** Not a secret; it says which token is in use. */
  clientId: string | null
}

export type EdgeAccessSave = { endpoint: string; clientId: string; clientSecret: string }

/** Desktop only. The secret goes in and never comes back out. */
export type EdgeAccessApi = {
  read: (endpoint: string) => Promise<EdgeAccessStatus>
  save: (token: EdgeAccessSave) => Promise<EdgeAccessStatus>
  remove: (endpoint: string) => Promise<EdgeAccessStatus>
}
