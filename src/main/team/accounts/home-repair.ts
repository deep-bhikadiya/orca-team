// Orca Team: a person can delete everything in their own folder, and so can a project's agent. Without the
// folder for temporary files nothing starts in their view of the server any more, so it is made again first.
import { lstat } from 'node:fs/promises'
import { join } from 'node:path'
import { runKeyedSerializedOperation } from '../../../shared/concurrency/keyed-serialized-operations'
import { TEAM_ACCOUNT_ENV, areTeamAccountsEnabled, personHome, personTmp } from './account-launch'
import { preparePersonHome } from './team-homes'
import { mirrorTranscripts, stopFollowing } from './transcript-mirror'

const repairing = new Map<string, Promise<void>>()
let codexAccounts: () => readonly string[] = () => []

export function setRepairedCodexAccounts(next: typeof codexAccounts): void {
  codexAccounts = next
}

const isThere = (path: string): Promise<boolean> =>
  lstat(path).then(
    () => true,
    () => false
  )

/** Before a program starts with this environment: makes its account's home and temporary folder again if
 *  either is gone. What is there stays. */
export async function repairHome(env: Record<string, string> | undefined): Promise<void> {
  const uid = Number(env?.[TEAM_ACCOUNT_ENV])
  if (!uid || !areTeamAccountsEnabled()) {
    return
  }
  await runKeyedSerializedOperation(repairing, String(uid), async () => {
    if ((await isThere(personTmp(uid))) && (await isThere(join(personHome(uid), '.orca')))) {
      return
    }
    console.warn(`[team] the home of account ${uid} was deleted, so it is set up again`)
    // The deleted folders are watched still.
    stopFollowing(uid)
    await preparePersonHome(uid, codexAccounts())
    await mirrorTranscripts(uid)
  })
}
