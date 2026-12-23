// Orca Team: a scheduled automation runs as the person who last saved it, so its prompt can reach only
// what they can. Whoever changes it takes it over.
import { areTeamAccountsEnabled } from '../accounts/account-launch'
import {
  activeTeamDirectory,
  type TeamDirectory,
  type TeamDirectoryUser
} from '../authz/team-directory'
import { currentTeamPerson, runAsAutomation } from './team-attribution'

let record: ((key: string, userId: string) => void) | null = null

export function setTeamAutomationRecorder(
  next: ((key: string, userId: string) => void) | null
): void {
  record = next
}

const keyOf = (automationId: string): string => `automation:${automationId}`

/** Who an automation runs as; undefined for one nobody saved here. */
export function automationPerson(
  directory: TeamDirectory,
  automationId: string
): TeamDirectoryUser | undefined {
  return directory.terminalOwner(keyOf(automationId))
}

export function noteAutomationSaved(automationId: string): void {
  const directory = activeTeamDirectory()
  const person = directory && currentTeamPerson(directory)
  if (person) {
    record?.(keyOf(automationId), person.id)
  }
}

/** `project` is empty for a bot's automation, which runs in the bot's own home. `run` gets the access check
 *  to repeat after a wait: the person can lose the project while a precheck runs. */
export async function runAsAutomationPerson<T>(
  automationId: string,
  run: (assertAccess: () => void) => Promise<T>,
  project?: string
): Promise<T> {
  const directory = activeTeamDirectory()
  // Schedules start with the server, before the team list has loaded.
  await directory?.ready
  const person = directory ? automationPerson(directory, automationId) : undefined
  if (directory && person) {
    const assertAccess = (): void => {
      const allowed = project
        ? directory.activeUserIdsFor(project).includes(person.id)
        : directory.user(person.id)?.status === 'active'
      if (!allowed) {
        throw new Error(
          'The person this automation runs as no longer has access to it. Save it again to run it as you.'
        )
      }
    }
    assertAccess()
    return runAsAutomation(person.id, () => run(assertAccess))
  }
  if (directory && areTeamAccountsEnabled()) {
    throw new Error('This automation has nobody to run as. Save it again to run it as you.')
  }
  return directory ? runAsAutomation(undefined, () => run(() => {})) : run(() => {})
}
