// Orca Team: starting a program in its account's view of the server. See own-view.ts for what is in one.

/** By account: what goes before its programs. Null for the owner and admins, who see the whole server. */
export type OwnViews = Record<string, string[] | null>

export const areOwnViewsOn = (env: NodeJS.ProcessEnv = process.env): boolean =>
  env.ORCA_TEAM_ACCOUNTS === '1' && env.ORCA_TEAM_OWN_VIEW === '1'

/** Refuses when the server has not said what an account may see. */
export function viewFor(account: string, views: () => OwnViews | undefined): string[] {
  if (!areOwnViewsOn()) {
    return []
  }
  const found = views()?.[account]
  if (found === undefined) {
    throw new Error('This could not be started yet: its project folders are not ready. Try again.')
  }
  return found ? [...found, '--'] : []
}
