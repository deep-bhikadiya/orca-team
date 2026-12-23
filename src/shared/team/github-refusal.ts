// Orca Team: finds why the server kept a project's Git from using GitHub in what Git printed.

/** Only the server's own go-between is reached under this address, so the sentence is ours. */
const REFUSED = /^fatal: unable to access 'http:\/\/github\.com\/.* error: (?:403|502)\s*$/m

export function githubRefusalIn(output: string): string | undefined {
  const end = output.search(REFUSED)
  if (end === -1) {
    return undefined
  }
  const said = output.slice(0, end).match(/^remote: .+$/gm)
  return said?.at(-1)?.slice('remote: '.length).trim()
}
