// Orca Team: a scheduled automation runs as the person who last saved it, so its prompt can reach only
// what they can. Whoever changes it takes it over.
import { areTeamAccountsEnabled } from '../accounts/account-launch'
import { activeTeamDirectory } from '../authz/team-directory'
import { currentTeamPerson, runAsTeamPerson } from './team-attribution'

let record: ((key: string, userId: string) => void) | null = null

export function setTeamAutomationRecorder(
  next: ((key: string, userId: string) => void) | null
): void {
  record = next
}

const keyOf = (automationId: string): string => `automation:${automationId}`

export function noteAutomationSaved(automationId: string): void {
  const directory = activeTeamDirectory()
  const person = directory && currentTeamPerson(directory)
  if (person) {
    record?.(keyOf(automationId), person.id)
  }
}

export function runAsAutomationPerson<T>(automationId: string, run: () => T): T {
  const directory = activeTeamDirectory()
  const person = directory?.terminalOwner(keyOf(automationId))
  if (person) {
    return runAsTeamPerson(person.id, run)
  }
  if (directory && areTeamAccountsEnabled()) {
    throw new Error('This automation has nobody to run as. Save it again to run it as you.')
  }
  return run()
}
