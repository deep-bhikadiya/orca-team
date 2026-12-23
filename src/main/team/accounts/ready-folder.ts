// Orca Team: something may start in a project's folder the moment it is made, such as an agent in a new
// worktree. It waits here until the folder is open to its people.
let makeReady: ((folder: string) => Promise<void>) | null = null

export function setReadyFolder(next: typeof makeReady): void {
  makeReady = next
}

export async function readyTeamFolder(folder: string | undefined): Promise<void> {
  if (makeReady && folder) {
    await makeReady(folder)
  }
}
